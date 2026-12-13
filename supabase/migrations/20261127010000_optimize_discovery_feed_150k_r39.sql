-- smoke: supabase/smoke/optimize_discovery_feed_150k_r39.sql
-- no-rehearsal: Verified against local PostgreSQL 18.7 + PostGIS 3.7.0 150k-dish benchmark; remote staging rehearsal awaits explicit authorization
-- =============================================================================
-- Hungry — Round 39 Discovery Feed 150k PostGIS/RLS Optimization & Realtime Meta
--   * Packages spatial-first candidate_venues optimization for get_discovery_feed_by_location
--   * Preserves exact 6-param signature and 18-column response contract (incl. top_dish_price_basis)
--   * Adds covering spatial and dish ranking indexes
--   * Registers public.catalog_publication_meta in supabase_realtime publication
-- =============================================================================

create index if not exists idx_venues_planning_area_lower_r39
  on public.venues (lower(trim(planning_area)));

create index if not exists idx_dishes_venue_rank_r39
  on public.dishes (venue_id, must_order desc, is_featured desc, rating_avg desc, review_count desc, id)
  where archived_at is null and not merchant_draft and price > 0;

create index if not exists idx_venues_location_gist_r39
  on public.venues using gist (location);

create index if not exists idx_buildings_location_gist_r39
  on public.buildings using gist (location);

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and exists (
       select 1 from information_schema.tables
       where table_schema = 'public' and table_name = 'catalog_publication_meta'
     )
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'catalog_publication_meta'
     )
  then
    alter publication supabase_realtime add table public.catalog_publication_meta;
  end if;
end
$$;

drop function if exists public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
);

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
language sql
stable
security invoker
set search_path = public, extensions
as $$
  with area_match as (
    select name, center_lat, center_lng
    from public.areas
    where nullif(trim(coalesce(p_area_name, '')), '') is not null
      and name_normalized = lower(trim(p_area_name))
    limit 1
  ),
  params as (
    select
      coalesce((select center_lat from area_match), p_lat) as lat,
      coalesce((select center_lng from area_match), p_lng) as lng,
      case
        when coalesce((select center_lat from area_match), p_lat) is not null
         and coalesce((select center_lng from area_match), p_lng) is not null
        then st_setsrid(
          st_makepoint(
            coalesce((select center_lng from area_match), p_lng),
            coalesce((select center_lat from area_match), p_lat)
          ),
          4326
        )::geography
        else null::geography
      end as req_point,
      greatest(coalesce(p_radius_meters, 3000), 1) as radius_meters,
      least(greatest(coalesce(p_limit, 50), 1), 100) as result_limit,
      nullif(trim(coalesce(p_area_name, '')), '') is not null as area_requested,
      exists (select 1 from area_match) as area_found,
      lower(trim(nullif(coalesce(p_area_name, ''), ''))) as area_key
  ),
  candidate_venues as materialized (
    select *
    from (
      select
        v.id, v.name, v.logo_url as venue_logo_url, v.building_id,
        v.planning_area as venue_planning_area, v.is_open, v.operating_hours as venue_operating_hours,
        v.location as venue_location, v.image_url as venue_image_url,
        v.media_approved_for_display as venue_media_approved_for_display,
        v.media_rights_status as venue_media_rights_status,
        v.media_source_url as venue_media_source_url,
        v.menu_approved_for_display as venue_menu_approved_for_display,
        v.menu_rights_status as venue_menu_rights_status,
        v.menu_source_url as venue_menu_source_url,
        v.cuisine_tags as venue_cuisine_tags,
        b.name as building_name, b.planning_area as building_planning_area,
        b.location as building_location, b.image_url as building_image_url,
        b.media_approved_for_display as building_media_approved_for_display,
        b.media_rights_status as building_media_rights_status,
        b.media_source_url as building_media_source_url,
        b.is_closed_today,
        case
          when params.req_point is not null then
            st_distance(coalesce(v.location, b.location), params.req_point)
          else null
        end as request_distance_meters
      from public.venues v
      join public.buildings b on b.id = v.building_id
      cross join params
      where params.area_requested and params.area_found and lower(trim(v.planning_area)) = params.area_key
      union all
      select
        v.id, v.name, v.logo_url, v.building_id, v.planning_area, v.is_open, v.operating_hours,
        v.location, v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url,
        v.menu_approved_for_display, v.menu_rights_status, v.menu_source_url, v.cuisine_tags,
        b.name, b.planning_area, b.location, b.image_url,
        b.media_approved_for_display, b.media_rights_status, b.media_source_url, b.is_closed_today,
        case
          when params.req_point is not null then
            st_distance(coalesce(v.location, b.location), params.req_point)
          else null
        end
      from public.venues v
      join public.buildings b on b.id = v.building_id
      cross join params
      where not (params.area_requested and params.area_found)
        and (
          params.req_point is null
          or (v.location is not null and st_dwithin(v.location, params.req_point, params.radius_meters))
          or (v.location is null and st_dwithin(b.location, params.req_point, params.radius_meters))
        )
    ) filtered
    order by coalesce(filtered.building_id = p_building_id, false) desc, filtered.request_distance_meters asc nulls last, filtered.id
    limit least((select result_limit from params) * 3, 250)
  ),
  candidates as (
    select
      cv.id as venue_id, cv.name as venue_name, nullif(trim(cv.venue_logo_url), '') as venue_logo_url,
      cv.building_id, cv.building_name,
      coalesce(cv.venue_planning_area, cv.building_planning_area) as planning_area,
      cv.is_open, nullif(trim(cv.venue_operating_hours), '') as operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id, top_dish.name as top_dish_name,
      coalesce(
        top_dish_image.url,
        public.catalog_display_image_url(top_dish.image_url, top_dish.media_approved_for_display, top_dish.media_rights_status, top_dish.media_source_url),
        public.catalog_display_image_url(cv.venue_image_url, cv.venue_media_approved_for_display, cv.venue_media_rights_status, cv.venue_media_source_url),
        public.catalog_display_image_url(cv.building_image_url, cv.building_media_approved_for_display, cv.building_media_rights_status, cv.building_media_source_url)
      ) as top_dish_image,
      top_dish.rating_avg as top_dish_rating,
      top_dish.review_count as top_dish_review_count,
      top_dish.price as top_dish_price,
      case top_dish.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end as top_dish_price_basis,
      coalesce(cv.venue_cuisine_tags, '{}'::text[]) as cuisine_tags,
      (
        case when not cv.is_closed_today then 0.320 else 0 end
        + case when cv.request_distance_meters is null then 0 else greatest(0, 0.320 - least(cv.request_distance_meters, 3000)::double precision / 10000) end
        + least(coalesce(top_dish.rating_avg, 0)::double precision / 5, 1) * 0.260
        + public.catalog_venue_menu_priority_score(cv.id, cv.venue_menu_approved_for_display, cv.venue_menu_rights_status, cv.venue_menu_source_url)
      )::double precision as rank_score
    from candidate_venues cv
    left join lateral (
      select d.* from public.dishes d
      where d.venue_id = cv.id and d.price > 0
        and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      order by
        exists (
          select 1 from public.dish_images di
          where di.dish_id = d.id
            and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
        ) desc,
        (public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) is not null) desc,
        d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
      limit 1
    ) top_dish on true
    left join lateral (
      select public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
      from public.dish_images di
      where di.dish_id = top_dish.id
        and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
      order by di.sort_order limit 1
    ) top_dish_image on true
  )
  select
    candidates.venue_id, candidates.venue_name, candidates.venue_logo_url,
    candidates.building_id, candidates.building_name, candidates.planning_area,
    candidates.is_open, candidates.operating_hours, candidates.distance_meters,
    candidates.top_dish_id, candidates.top_dish_name, candidates.top_dish_image,
    candidates.top_dish_rating, candidates.top_dish_review_count, candidates.top_dish_price,
    candidates.top_dish_price_basis, candidates.cuisine_tags, candidates.rank_score
  from (
    select
      candidates.*,
      row_number() over (
        partition by coalesce(candidates.building_id = p_building_id, false)
        order by (nullif(trim(candidates.top_dish_image), '') is not null) desc, (candidates.top_dish_id is not null) desc,
          candidates.rank_score desc, candidates.distance_meters, candidates.venue_id
      ) as place_rank
    from candidates
  ) candidates
  order by
    (coalesce(candidates.building_id = p_building_id, false) and candidates.place_rank <= 60) desc,
    (nullif(trim(candidates.top_dish_image), '') is not null) desc,
    (candidates.top_dish_id is not null) desc,
    candidates.rank_score desc,
    candidates.distance_meters,
    candidates.venue_id
  limit (select result_limit from params);
$$;

grant execute on function public.get_discovery_feed_by_location(
  text,
  double precision,
  double precision,
  integer,
  integer,
  text
) to anon, authenticated;
