-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/optimize_discovery_feed_knn_r42.sql
-- Exact R39 candidate and ranking semantics with a safe KNN distance bound.
-- Depends on R32 consumer publication gates and the R39 geography indexes.

create index if not exists idx_venues_location_null_building_r42
  on public.venues (building_id)
  where location is null;

-- Resolves strictly consumer-eligible candidate venue IDs using GiST KNN without
-- letting RLS security barriers defeat spatial index pushdown under anon/authenticated.
create or replace function public.catalog_discovery_candidate_venues_r42(
  p_area_key text,
  p_point geography,
  p_radius double precision,
  p_candidate_limit integer,
  p_building_id text default null
)
returns table (
  venue_id text,
  request_distance_meters double precision
)
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_scan_limit integer := greatest(coalesce(p_candidate_limit, 250), 1) * 2;
begin
  if p_area_key is not null then
    return query
    select
      v.id as venue_id,
      case
        when p_point is not null then st_distance(coalesce(v.location, b.location), p_point)
        else null::double precision
      end as request_distance_meters
    from public.venues v
    join public.buildings b on b.id = v.building_id
    where lower(trim(v.planning_area)) = p_area_key
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not exists (
        select 1 from public.catalog_item_publication_holds h
        where h.active = true and h.entity_type = 'venue' and h.entity_id = v.id and h.hold_scope = 'whole_item'
      )
    order by coalesce(v.building_id = p_building_id, false) desc,
      request_distance_meters asc nulls last, v.id
    limit p_candidate_limit;
    return;
  end if;

  if p_point is null then
    return query
    select
      v.id as venue_id,
      null::double precision as request_distance_meters
    from public.venues v
    join public.buildings b on b.id = v.building_id
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not exists (
        select 1 from public.catalog_item_publication_holds h
        where h.active = true and h.entity_type = 'venue' and h.entity_id = v.id and h.hold_scope = 'whole_item'
      )
    order by coalesce(v.building_id = p_building_id, false) desc, v.id
    limit p_candidate_limit;
    return;
  end if;

  return query
  with spatial_candidates as (
    select
      k.id,
      k.building_id,
      k.operating_status,
      st_distance(k.location, p_point) as dist_m
    from (
      select v.id, v.building_id, v.operating_status, v.location
      from public.venues v
      where v.location is not null
      order by v.location <-> p_point
      limit v_scan_limit
    ) k
    union all
    select
      v.id,
      v.building_id,
      v.operating_status,
      nb.dist_m
    from (
      select b.id, st_distance(b.location, p_point) as dist_m
      from public.buildings b
      where b.location is not null
      order by b.location <-> p_point
      limit p_candidate_limit
    ) nb
    join public.venues v on v.building_id = nb.id and v.location is null
    where nb.dist_m <= p_radius
  )
  select
    sc.id as venue_id,
    sc.dist_m as request_distance_meters
  from spatial_candidates sc
  where sc.dist_m <= p_radius
    and coalesce(sc.operating_status, 'open_permanently') = 'open_permanently'
    and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = sc.id)
    and not exists (
      select 1 from public.catalog_item_publication_holds h
      where h.active = true and h.entity_type = 'venue' and h.entity_id = sc.id and h.hold_scope = 'whole_item'
    )
  order by coalesce(sc.building_id = p_building_id, false) desc,
    sc.dist_m asc nulls last, sc.id
  limit p_candidate_limit;
end;
$$;

revoke all on function public.catalog_discovery_candidate_venues_r42(
  text,
  geography,
  double precision,
  integer,
  text
) from public;

grant execute on function public.catalog_discovery_candidate_venues_r42(
  text,
  geography,
  double precision,
  integer,
  text
) to anon, authenticated;

create or replace function public.get_discovery_feed_by_location(
  p_area_name text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_limit integer default 50,
  p_building_id text default null
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  building_id text,
  building_name text,
  planning_area text,
  is_open boolean,
  operating_hours text,
  distance_meters integer,
  top_dish_id text,
  top_dish_name text,
  top_dish_image text,
  top_dish_rating numeric,
  top_dish_review_count integer,
  top_dish_price numeric,
  top_dish_price_basis text,
  cuisine_tags text[],
  rank_score double precision
)
language plpgsql
stable
security invoker
set search_path = public, extensions
as $$
declare
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_area_key text := nullif(lower(trim(p_area_name)), '');
  v_area_lat double precision;
  v_area_lng double precision;
  v_point geography;
  v_radius double precision := greatest(coalesce(p_radius_meters, 3000), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_candidate_limit integer := least(greatest(v_limit * 3, 250), 250);
begin
  if v_area_key is not null then
    select a.center_lat, a.center_lng into v_area_lat, v_area_lng
    from public.areas a
    where a.name_normalized = v_area_key;

    if found then
      v_lat := coalesce(v_area_lat, v_lat);
      v_lng := coalesce(v_area_lng, v_lng);
    else
      v_area_key := null;
    end if;
  end if;

  if v_lat is not null and v_lng is not null then
    v_point := st_setsrid(st_makepoint(v_lng, v_lat), 4326)::geography;
  end if;

  return query
  with candidate_venues as materialized (
    select
      v.id,
      v.name,
      nullif(trim(v.logo_url), '') as venue_logo_url,
      v.building_id,
      b.name as building_name,
      coalesce(v.planning_area, b.planning_area) as planning_area,
      v.is_open,
      nullif(trim(v.operating_hours), '') as operating_hours,
      v.cuisine_tags,
      b.is_closed_today,
      pm.request_distance_meters,
      public.catalog_display_image_url(
        v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
      ) as venue_image,
      public.catalog_display_image_url(
        b.image_url, b.media_approved_for_display, b.media_rights_status, b.media_source_url
      ) as building_image,
      public.catalog_menu_is_displayable(
        v.menu_approved_for_display, v.menu_rights_status, v.menu_source_url
      ) as venue_menu_approved
    from public.catalog_discovery_candidate_venues_r42(
      v_area_key, v_point, v_radius, v_candidate_limit, p_building_id
    ) pm
    join public.venues v on v.id = pm.venue_id
    join public.buildings b on b.id = v.building_id
    -- Consumer eligibility must also hold for viewers with merchant RLS grants.
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
    order by coalesce(v.building_id = p_building_id, false) desc,
      pm.request_distance_meters asc nulls last, v.id
    limit v_candidate_limit
  ), candidates as (
    select
      cv.id as venue_id,
      cv.name as venue_name,
      cv.venue_logo_url,
      cv.building_id,
      cv.building_name,
      cv.planning_area,
      cv.is_open,
      cv.operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id,
      top_dish.name as top_dish_name,
      coalesce(top_dish.approved_image, top_dish.primary_image, cv.venue_image, cv.building_image) as top_dish_image,
      top_dish.rating_avg as top_dish_rating,
      top_dish.review_count as top_dish_review_count,
      top_dish.price as top_dish_price,
      case top_dish.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end as top_dish_price_basis,
      coalesce(cv.cuisine_tags, '{}'::text[]) as cuisine_tags,
      (
        case when not cv.is_closed_today then 0.320 else 0 end
        + case when cv.request_distance_meters is null then 0
            else greatest(0, 0.320 - least(cv.request_distance_meters, 3000)::double precision / 10000)
          end
        + least(coalesce(top_dish.rating_avg, 0)::double precision / 5, 1) * 0.260
        + case when cv.venue_menu_approved then 0.080 else 0 end
        + least(coalesce(top_dish.eligible_dishes, 0)::double precision / 8.0, 1.0) * 0.120
      )::double precision as rank_score
    from candidate_venues cv
    left join lateral (
      select
        d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
        di.approved_image,
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) as primary_image,
        count(*) over () as eligible_dishes
      from public.dishes d
      left join lateral (
        select public.catalog_display_image_url(
          di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
        ) as approved_image
        from public.dish_images di
        where di.dish_id = d.id
          and public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          ) is not null
        order by di.sort_order, di.id
        limit 1
      ) di on true
      where d.venue_id = cv.id
        and d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
      order by (di.approved_image is not null) desc,
        (public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) is not null) desc,
        d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
      limit 1
    ) top_dish on true
  )
  select
    ranked.venue_id, ranked.venue_name, ranked.venue_logo_url, ranked.building_id,
    ranked.building_name, ranked.planning_area, ranked.is_open, ranked.operating_hours,
    ranked.distance_meters, ranked.top_dish_id, ranked.top_dish_name, ranked.top_dish_image,
    ranked.top_dish_rating, ranked.top_dish_review_count, ranked.top_dish_price,
    ranked.top_dish_price_basis, ranked.cuisine_tags, ranked.rank_score
  from (
    select candidates.*, row_number() over (
      partition by coalesce(candidates.building_id = p_building_id, false)
      order by (candidates.top_dish_image is not null) desc, (candidates.top_dish_id is not null) desc,
        candidates.rank_score desc, candidates.distance_meters, candidates.venue_id
    ) as place_rank
    from candidates
  ) ranked
  order by
    (coalesce(ranked.building_id = p_building_id, false) and ranked.place_rank <= 60) desc,
    (ranked.top_dish_image is not null) desc,
    (ranked.top_dish_id is not null) desc,
    ranked.rank_score desc, ranked.distance_meters, ranked.venue_id
  limit v_limit;
end;
$$;

grant execute on function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) to anon, authenticated;
