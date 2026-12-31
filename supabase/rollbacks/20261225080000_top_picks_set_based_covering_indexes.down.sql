-- Rollback for 20261225080000_top_picks_set_based_covering_indexes.sql

drop index if exists public.idx_venues_open_location_cover_v1;
drop index if exists public.idx_dishes_top_picks_cover_v1;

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
  v_picked_dish_ids text[] := '{}'::text[];
  v_picked_dists integer[] := '{}'::integer[];
  v_collected integer := 0;
  v_cutoff_dist integer := null;
  v_rec record;
  v_pick record;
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

  for v_rec in
    select
      k.id as venue_id,
      st_distance(coalesce(k.location, b.location), v_point)::integer as distance_meters
    from public.venues k
    join public.buildings b on b.id = k.building_id
    where (
        (k.location is not null and st_dwithin(k.location, v_point, v_retrieval_radius))
        or (k.location is null and b.location is not null and st_dwithin(b.location, v_point, v_retrieval_radius))
      )
      and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(k.location, b.location), v_point) <= v_retrieval_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
    order by distance_meters asc, k.id asc
  loop
    if v_cutoff_dist is not null and v_rec.distance_meters > v_cutoff_dist then
      exit;
    end if;

    for v_pick in
      select cand.dish_id
      from (
        select
          d.id as dish_id,
          d.must_order,
          d.is_featured,
          d.rating_avg,
          d.review_count
        from public.dishes d
        where d.venue_id = v_rec.venue_id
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
          and (
            v_dietary_count = 0
            or (
              select count(*)
              from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id
                and ddf.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count
          )
        union all
        select
          d.id as dish_id,
          d.must_order,
          d.is_featured,
          d.rating_avg,
          d.review_count
        from public.dishes d
        where d.venue_id = v_rec.venue_id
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
          and (
            v_dietary_count = 0
            or (
              select count(*)
              from public.dish_dietary_flags ddf
              where ddf.dish_id = d.id
                and ddf.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count
          )
      ) cand
      order by
        cand.must_order desc,
        cand.is_featured desc,
        cand.rating_avg desc,
        cand.review_count desc,
        cand.dish_id
      limit v_per_stall
    loop
      v_picked_dish_ids := array_append(v_picked_dish_ids, v_pick.dish_id);
      v_picked_dists := array_append(v_picked_dists, v_rec.distance_meters);
      v_collected := v_collected + 1;
    end loop;

    if v_collected >= v_limit and v_cutoff_dist is null then
      v_cutoff_dist := v_rec.distance_meters;
    end if;
  end loop;

  if v_collected = 0 then
    return;
  end if;

  return query
  with picked as materialized (
    select
      p.dish_id,
      p.distance_meters
    from unnest(v_picked_dish_ids, v_picked_dists) as p(dish_id, distance_meters)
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
    pk.distance_meters,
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
  from picked pk
  join public.dishes d on d.id = pk.dish_id
  join public.venues k on k.id = d.venue_id
  join public.buildings b on b.id = k.building_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  order by
    pk.distance_meters asc,
    d.rating_avg desc nulls last,
    d.review_count desc,
    d.id
  limit v_limit;
end;
$$;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated;
