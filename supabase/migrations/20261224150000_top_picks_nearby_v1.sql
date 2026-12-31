-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/top_picks_nearby_v1.sql
-- Phase 3: Multi-dish-per-stall nearby Top 3 RPC (up to p_per_stall_limit standalone meals per
-- stall, exact venue/building coordinate_source, availability, dietary superset, and taste vector
-- hydrated in one spatial-KNN call).
-- Rollback: supabase/rollbacks/20261224150000_top_picks_nearby_v1.down.sql

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/get_top_picks_nearby_v1',
  60,
  120,
  'Phase 3 multi-dish Top 3 nearby meals RPC'
)
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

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
  v_exclude text[] := coalesce(p_exclude_dish_ids, '{}'::text[]);
begin
  if p_lat is null or p_lng is null then
    return;
  end if;

  v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;

  return query
  with nearby_venues as materialized (
    select
      nv.id as venue_id,
      nv.name as venue_name,
      nullif(trim(nv.logo_url), '') as venue_logo_url,
      nv.building_id,
      b.name as building_name,
      coalesce(nv.planning_area, b.planning_area) as planning_area,
      nullif(trim(nv.operating_hours), '') as operating_hours,
      nv.is_open,
      coalesce(nv.latitude, b.latitude) as venue_latitude,
      coalesce(nv.longitude, b.longitude) as venue_longitude,
      case when nv.location is not null then 'venue' else 'building' end as coordinate_source,
      st_distance(coalesce(nv.location, b.location), v_point)::integer as distance_meters
    from (
      select
        k.id,
        k.name,
        k.logo_url,
        k.building_id,
        k.planning_area,
        k.operating_hours,
        k.is_open,
        k.latitude,
        k.longitude,
        k.location,
        k.operating_status
      from public.venues k
      where k.location is not null
      order by k.location <-> v_point
      limit 160
    ) nv
    join public.buildings b on b.id = nv.building_id
    where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(nv.location, b.location), v_point) <= v_retrieval_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
    order by distance_meters asc, nv.id
    limit 60
  ),
  per_stall_dishes as (
    select
      d.id as dish_id,
      d.name as dish_name,
      nv.venue_id,
      nv.venue_name,
      nv.venue_logo_url,
      nv.building_id,
      nv.building_name,
      nv.planning_area,
      nv.operating_hours,
      nv.is_open,
      nv.venue_latitude,
      nv.venue_longitude,
      nv.coordinate_source,
      nv.distance_meters,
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
    from nearby_venues nv
    cross join lateral (
      select d.*
      from public.dishes d
      where d.venue_id = nv.venue_id
        and d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        and (p_max_price is null or d.price <= p_max_price)
        and not ('sold_out' = any(coalesce(d.availability_flags, '{}'::text[])))
        and not (d.id = any(v_exclude))
        and (
          (d.is_standalone_meal = true and not coalesce(d.is_sharing_bundle, false) and v_slot = any(coalesce(d.meal_slots, '{}'::text[])))
          or (d.meal_slots is null and d.course = 'Main')
        )
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
        and (
          cardinality(v_dietary) = 0
          or not exists (
            select 1
            from unnest(v_dietary) as req(flag)
            where not exists (
              select 1
              from public.dish_dietary_flags ddf
              join public.dietary_flags df on df.id = ddf.dietary_flag_id
              where ddf.dish_id = d.id
                and df.slug::text = req.flag
            )
          )
        )
      order by
        d.must_order desc,
        d.is_featured desc,
        d.rating_avg desc,
        d.review_count desc,
        d.id
      limit v_per_stall
    ) d
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  )
  select *
  from per_stall_dishes psd
  order by
    psd.distance_meters asc,
    psd.rating desc nulls last,
    psd.review_count desc,
    psd.dish_id
  limit v_limit;
end;
$$;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated;
