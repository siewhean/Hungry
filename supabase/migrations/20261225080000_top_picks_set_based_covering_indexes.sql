-- smoke: supabase/smoke/home_catalog_evidence.sql
-- Step 5C set-based covering-index optimization for Top Picks & Featured:
--   1. Add compact covering partial indexes on public.venues and public.dishes so spatial
--      venue scans and meal-slot candidate scans stay resident in shared_buffers with zero
--      or minimal random heap reads.
--   2. Replace the PL/pgSQL per-venue loop in get_top_picks_nearby_v1 with a single set-based
--      SQL query (two clean paths: v_dietary_count = 0 pipelined LATERAL vs v_dietary_count > 0
--      index-only covering scan before dish_is_consumer_publishable_r32).
-- Rollback: supabase/rollbacks/20261225080000_top_picks_set_based_covering_indexes.down.sql

create index if not exists idx_venues_open_location_cover_v1
  on public.venues using gist (location)
  include (id, building_id)
  where location is not null
    and coalesce(operating_status, 'open_permanently') = 'open_permanently';

create index if not exists idx_dishes_top_picks_cover_v1
  on public.dishes (venue_id, must_order desc, is_featured desc, rating_avg desc, review_count desc, id)
  include (price, meal_slots, availability_flags)
  where archived_at is null
    and not merchant_draft
    and price > 0
    and is_standalone_meal = true
    and not coalesce(is_sharing_bundle, false);

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/get_top_picks_nearby_v1',
  60,
  120,
  'Phase 3/Step 5C multi-dish Top 3 nearby meals RPC (set-based covering-index scan)'
)
on conflict (route) do nothing;

create or replace function public.get_top_picks_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 1000,
  p_meal_slot text default 'lunch',
  p_dietary_flags text[] default '{}'::text[],
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}'::text[],
  p_per_stall_limit integer default 3,
  p_limit integer default 36
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  venue_logo_url text,
  building_id text,
  building_name text,
  planning_area text,
  operating_hours text,
  is_open boolean,
  venue_latitude double precision,
  venue_longitude double precision,
  coordinate_source text,
  distance_meters integer,
  price numeric,
  price_range text,
  rating numeric,
  review_count integer,
  image_url text,
  food_type text,
  food_category text,
  course text,
  meal_slots text[],
  is_standalone_meal boolean,
  is_sharing_bundle boolean,
  meal_classification_source text,
  meal_classification_confidence numeric,
  availability_flags text[],
  dietary_flags text[],
  taste_vector jsonb,
  taste_confidence numeric,
  taste_source text,
  media_rights_status text
)
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_point geography;
  v_retrieval_radius double precision := least(greatest(coalesce(p_radius_meters, 1000), 100), 1250);
  v_slot text := case
    when p_meal_slot in ('breakfast', 'lunch', 'dinner', 'supper') then p_meal_slot
    else 'lunch'
  end;
  v_per_stall integer := least(greatest(coalesce(p_per_stall_limit, 3), 1), 5);
  v_limit integer := least(greatest(coalesce(p_limit, 36), 1), 60);
  v_dietary text[] := coalesce(p_dietary_flags, '{}'::text[]);
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
  v_exclude text[] := coalesce(p_exclude_dish_ids, '{}'::text[]);
begin
  if p_lat is null or p_lng is null then
    return;
  end if;

  if cardinality(v_dietary) > 0 then
    select coalesce(array_agg(df.id), '{}'::uuid[])
    into v_dietary_ids
    from public.dietary_flags df
    where df.slug::text = any(v_dietary);

    v_dietary_count := cardinality(v_dietary_ids);
    if v_dietary_count < cardinality(v_dietary) then
      return;
    end if;
  end if;

  v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;

  if v_dietary_count = 0 then
    return query
    with eligible_venues as materialized (
      select
        v_raw.venue_id,
        v_raw.distance_meters
      from (
        select
          k.id as venue_id,
          st_distance(k.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(k.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
        union all
        select
          k.id as venue_id,
          st_distance(b.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is null
          and b.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(b.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
      ) v_raw
      order by v_raw.distance_meters asc, v_raw.venue_id asc
    ),
    picked_raw as materialized (
      select
        pick.dish_id,
        nv.distance_meters
      from eligible_venues nv
      cross join lateral (
        select
          cand.dish_id
        from (
          select
            d.id as dish_id,
            d.must_order,
            d.is_featured,
            d.rating_avg,
            d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.is_standalone_meal = true
            and not coalesce(d.is_sharing_bundle, false)
            and v_slot = any(coalesce(d.meal_slots, '{}'::text[]))
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
          union all
          select
            d.id as dish_id,
            d.must_order,
            d.is_featured,
            d.rating_avg,
            d.review_count
          from public.dishes d
          where d.venue_id = nv.venue_id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
            and d.meal_slots is null
            and d.course = 'Main'
            and (p_max_price is null or d.price <= p_max_price)
            and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
            and not (d.id = any(v_exclude))
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
        ) cand
        order by
          cand.must_order desc,
          cand.is_featured desc,
          cand.rating_avg desc,
          cand.review_count desc,
          cand.dish_id
        limit v_per_stall
      ) pick
      limit (v_limit * 2)
    ),
    top_rows as materialized (
      select
        d.id as dish_id,
        d.name as dish_name,
        k.id as venue_id,
        k.name as venue_name,
        nullif(trim(k.logo_url), '') as venue_logo_url,
        k.building_id,
        b.name as building_name,
        coalesce(k.planning_area, b.planning_area) as planning_area,
        nullif(trim(k.operating_hours), '') as operating_hours,
        k.is_open,
        coalesce(k.latitude, b.latitude) as venue_latitude,
        coalesce(k.longitude, b.longitude) as venue_longitude,
        case when k.location is not null then 'venue' else 'building' end as coordinate_source,
        pk.distance_meters,
        d.price,
        d.price_range,
        d.rating_avg as rating,
        d.review_count,
        d.image_url as raw_image_url,
        d.media_approved_for_display,
        d.media_rights_status,
        d.media_source_url,
        d.food_type,
        d.food_category,
        d.course,
        d.meal_slots,
        d.is_standalone_meal,
        d.is_sharing_bundle,
        d.meal_classification_source,
        d.meal_classification_confidence,
        coalesce(d.availability_flags, '{}'::text[]) as availability_flags
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      join public.venues k on k.id = d.venue_id
      join public.buildings b on b.id = k.building_id
      order by
        pk.distance_meters asc,
        d.rating_avg desc nulls last,
        d.review_count desc,
        d.id
      limit v_limit
    )
    select
      tr.dish_id,
      tr.dish_name,
      tr.venue_id,
      tr.venue_name,
      tr.venue_logo_url,
      tr.building_id,
      tr.building_name,
      tr.planning_area,
      tr.operating_hours,
      tr.is_open,
      tr.venue_latitude,
      tr.venue_longitude,
      tr.coordinate_source,
      tr.distance_meters,
      tr.price,
      tr.price_range,
      tr.rating,
      tr.review_count,
      coalesce(
        (
          select public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          )
          from public.dish_images di
          where di.dish_id = tr.dish_id
            and public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) is not null
          order by di.sort_order, di.id
          limit 1
        ),
        public.catalog_display_image_url(
          tr.raw_image_url, tr.media_approved_for_display, tr.media_rights_status, tr.media_source_url
        )
      ) as image_url,
      tr.food_type,
      tr.food_category,
      tr.course,
      tr.meal_slots,
      tr.is_standalone_meal,
      tr.is_sharing_bundle,
      tr.meal_classification_source,
      tr.meal_classification_confidence,
      tr.availability_flags,
      coalesce(
        (
          select array_agg(df.slug::text order by df.slug::text)
          from public.dish_dietary_flags ddf
          join public.dietary_flags df on df.id = ddf.dietary_flag_id
          where ddf.dish_id = tr.dish_id
        ),
        '{}'::text[]
      ) as dietary_flags,
      case
        when dtv.dish_id is not null then jsonb_build_object(
          'sweet', dtv.sweet,
          'spicy', dtv.spicy,
          'sour', dtv.sour,
          'salty', dtv.salty,
          'rich', dtv.rich,
          'aromatic', dtv.aromatic
        )
        else null::jsonb
      end as taste_vector,
      case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      tr.media_rights_status
    from top_rows tr
    left join public.dish_taste_vectors dtv on dtv.dish_id = tr.dish_id
    order by
      tr.distance_meters asc,
      tr.rating desc nulls last,
      tr.review_count desc,
      tr.dish_id;
  else
    return query
    with eligible_venues as materialized (
      select
        k.id as venue_id,
        st_distance(k.location, v_point)::integer as distance_meters
      from public.venues k
      join public.buildings b on b.id = k.building_id
      where k.location is not null
        and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
        and st_dwithin(k.location, v_point, v_retrieval_radius)
        and not b.is_closed_today
        and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
        and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
      union all
      select
        k.id as venue_id,
        st_distance(b.location, v_point)::integer as distance_meters
      from public.venues k
      join public.buildings b on b.id = k.building_id
      where k.location is null
        and b.location is not null
        and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
        and st_dwithin(b.location, v_point, v_retrieval_radius)
        and not b.is_closed_today
        and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
        and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
    ),
    covered_candidates as materialized (
      select
        d.id as dish_id,
        d.venue_id,
        nv.distance_meters,
        d.must_order,
        d.is_featured,
        d.rating_avg,
        d.review_count
      from eligible_venues nv
      join public.dishes d on d.venue_id = nv.venue_id
      where d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and d.is_standalone_meal = true
        and not coalesce(d.is_sharing_bundle, false)
        and v_slot = any(coalesce(d.meal_slots, '{}'::text[]))
        and (p_max_price is null or d.price <= p_max_price)
        and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
        and not (d.id = any(v_exclude))
        and (
          select count(*)
          from public.dish_dietary_flags ddf
          where ddf.dish_id = d.id
            and ddf.dietary_flag_id = any(v_dietary_ids)
        ) = v_dietary_count
      union all
      select
        d.id as dish_id,
        d.venue_id,
        nv.distance_meters,
        d.must_order,
        d.is_featured,
        d.rating_avg,
        d.review_count
      from eligible_venues nv
      join public.dishes d on d.venue_id = nv.venue_id
      where d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and d.meal_slots is null
        and d.course = 'Main'
        and (p_max_price is null or d.price <= p_max_price)
        and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
        and not (d.id = any(v_exclude))
        and (
          select count(*)
          from public.dish_dietary_flags ddf
          where ddf.dish_id = d.id
            and ddf.dietary_flag_id = any(v_dietary_ids)
        ) = v_dietary_count
    ),
    published_candidates as (
      select
        cc.dish_id,
        cc.distance_meters,
        cc.rating_avg,
        cc.review_count,
        row_number() over (
          partition by cc.venue_id
          order by
            cc.must_order desc,
            cc.is_featured desc,
            cc.rating_avg desc,
            cc.review_count desc,
            cc.dish_id
        ) as stall_rn
      from covered_candidates cc
      join public.dishes d on d.id = cc.dish_id
      where public.dish_is_consumer_publishable_r32(
        d.id, d.venue_id, d.archived_at, d.merchant_draft,
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
        d.canonical_dish_id, d.variant_id, d.image_sha256
      )
    ),
    top_ids as materialized (
      select
        pc.dish_id,
        pc.distance_meters
      from published_candidates pc
      where pc.stall_rn <= v_per_stall
      order by
        pc.distance_meters asc,
        pc.rating_avg desc nulls last,
        pc.review_count desc,
        pc.dish_id
      limit v_limit
    )
    select
      d.id as dish_id,
      d.name as dish_name,
      k.id as venue_id,
      k.name as venue_name,
      nullif(trim(k.logo_url), '') as venue_logo_url,
      k.building_id,
      b.name as building_name,
      coalesce(k.planning_area, b.planning_area) as planning_area,
      nullif(trim(k.operating_hours), '') as operating_hours,
      k.is_open,
      coalesce(k.latitude, b.latitude) as venue_latitude,
      coalesce(k.longitude, b.longitude) as venue_longitude,
      case when k.location is not null then 'venue' else 'building' end as coordinate_source,
      ti.distance_meters,
      d.price,
      d.price_range,
      d.rating_avg as rating,
      d.review_count,
      coalesce(
        (
          select public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          )
          from public.dish_images di
          where di.dish_id = d.id
            and public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            ) is not null
          order by di.sort_order, di.id
          limit 1
        ),
        public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        )
      ) as image_url,
      d.food_type,
      d.food_category,
      d.course,
      d.meal_slots,
      d.is_standalone_meal,
      d.is_sharing_bundle,
      d.meal_classification_source,
      d.meal_classification_confidence,
      coalesce(d.availability_flags, '{}'::text[]) as availability_flags,
      coalesce(
        (
          select array_agg(df.slug::text order by df.slug::text)
          from public.dish_dietary_flags ddf
          join public.dietary_flags df on df.id = ddf.dietary_flag_id
          where ddf.dish_id = d.id
        ),
        '{}'::text[]
      ) as dietary_flags,
      case
        when dtv.dish_id is not null then jsonb_build_object(
          'sweet', dtv.sweet,
          'spicy', dtv.spicy,
          'sour', dtv.sour,
          'salty', dtv.salty,
          'rich', dtv.rich,
          'aromatic', dtv.aromatic
        )
        else null::jsonb
      end as taste_vector,
      case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      d.media_rights_status
    from top_ids ti
    join public.dishes d on d.id = ti.dish_id
    join public.venues k on k.id = d.venue_id
    join public.buildings b on b.id = k.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    order by
      ti.distance_meters asc,
      d.rating_avg desc nulls last,
      d.review_count desc,
      d.id;
  end if;
end;
$$;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated;
