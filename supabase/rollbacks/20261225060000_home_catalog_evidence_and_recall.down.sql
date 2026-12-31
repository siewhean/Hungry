-- Rollback for 20261225060000_home_catalog_evidence_and_recall.sql

drop index if exists public.idx_dish_images_featured_genuine_by_dish;

create or replace function public.catalog_raw_dish_cards_fill_food_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_type is null
     or new.food_category is null
     or new.meal_slots is null
     or new.is_standalone_meal is null
     or new.meal_classification_source is null then
    select
      coalesce(new.food_type, d.food_type),
      coalesce(new.food_category, d.food_category),
      coalesce(new.meal_slots, d.meal_slots),
      coalesce(new.is_standalone_meal, d.is_standalone_meal),
      coalesce(new.is_sharing_bundle, d.is_sharing_bundle, false),
      coalesce(new.meal_classification_source, d.meal_classification_source),
      coalesce(new.meal_classification_confidence, d.meal_classification_confidence)
    into
      new.food_type,
      new.food_category,
      new.meal_slots,
      new.is_standalone_meal,
      new.is_sharing_bundle,
      new.meal_classification_source,
      new.meal_classification_confidence
    from public.dishes d
    where d.id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_raw_dish_cards_fill_food_type() from public, anon, authenticated;

drop function if exists public.get_featured_stalls_nearby_v1(
  double precision,
  double precision,
  integer,
  text[],
  integer,
  integer
);

create function public.get_featured_stalls_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}'::text[],
  p_stall_limit integer default 12,
  p_dishes_per_stall integer default 12
)
returns table (
  venue_id text,
  venue_name text,
  venue_logo_url text,
  venue_cover_url text,
  venue_cover_rights_status text,
  building_id text,
  building_name text,
  address text,
  unit_number text,
  floor text,
  planning_area text,
  cuisine_tags text[],
  google_rating numeric,
  google_review_count integer,
  venue_latitude double precision,
  venue_longitude double precision,
  distance_meters integer,
  dish_id text,
  dish_name text,
  price numeric,
  price_range text,
  rating numeric,
  review_count integer,
  must_order boolean,
  image_url text,
  media_rights_status text,
  image_quality_score smallint,
  hero_eligible boolean,
  perceptual_hash text,
  image_sha256 text,
  food_type text,
  dietary_flags text[],
  taste_vector jsonb,
  taste_confidence numeric,
  stall_photo_count integer
)
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_point geography;
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 500), 5000);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 12), 1), 24);
  v_dishes_per_stall integer := least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20);
  v_dietary text[] := coalesce(p_dietary_flags, '{}'::text[]);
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
      case
        when nv.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and public.catalog_display_image_url(
            nv.image_url, nv.media_approved_for_display, nv.media_rights_status, nv.media_source_url
          ) is not null
        then public.catalog_display_image_url(
          nv.image_url, nv.media_approved_for_display, nv.media_rights_status, nv.media_source_url
        )
        else null::text
      end as venue_cover_url,
      case
        when nv.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
        then nv.media_rights_status
        else null::text
      end as venue_cover_rights_status,
      nv.building_id,
      b.name as building_name,
      coalesce(nullif(trim(nv.address), ''), nullif(trim(b.address), '')) as address,
      coalesce(nullif(trim(nv.unit_number), ''), '') as unit_number,
      coalesce(nullif(trim(nv.floor), ''), '') as floor,
      coalesce(nv.planning_area, b.planning_area) as planning_area,
      coalesce(nv.cuisine_tags, '{}'::text[]) as cuisine_tags,
      nv.google_rating,
      nv.google_review_count,
      coalesce(nv.latitude, b.latitude) as venue_latitude,
      coalesce(nv.longitude, b.longitude) as venue_longitude,
      st_distance(coalesce(nv.location, b.location), v_point)::integer as distance_meters
    from (
      select k.*
      from public.venues k
      where k.location is not null
      order by k.location <-> v_point
      limit 220
    ) nv
    join public.buildings b on b.id = nv.building_id
    where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
    order by distance_meters asc, nv.id
    limit 120
  ),
  candidate_venues as materialized (
    select
      nv.*,
      count(distinct d.image_url)::integer as approx_photo_count
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    where d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and (nv.venue_logo_url is null or d.image_url <> nv.venue_logo_url)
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
    group by
      nv.venue_id, nv.venue_name, nv.venue_logo_url, nv.venue_cover_url, nv.venue_cover_rights_status,
      nv.building_id, nv.building_name, nv.address, nv.unit_number, nv.floor, nv.planning_area,
      nv.cuisine_tags, nv.google_rating, nv.google_review_count, nv.venue_latitude, nv.venue_longitude,
      nv.distance_meters
    having count(distinct d.image_url) >= 5
    order by
      count(distinct d.image_url) desc,
      (nv.venue_cover_url is not null) desc,
      coalesce(nv.google_rating, 0) desc,
      coalesce(nv.google_review_count, 0) desc,
      nv.distance_meters asc,
      nv.venue_id
    limit greatest(v_stall_limit * 2, 24)
  ),
  genuine_dishes as (
    select
      cv.venue_id,
      cv.venue_name,
      cv.venue_logo_url,
      cv.venue_cover_url,
      cv.venue_cover_rights_status,
      cv.building_id,
      cv.building_name,
      cv.address,
      cv.unit_number,
      cv.floor,
      cv.planning_area,
      cv.cuisine_tags,
      cv.google_rating,
      cv.google_review_count,
      cv.venue_latitude,
      cv.venue_longitude,
      cv.distance_meters,
      d.id as dish_id,
      d.name as dish_name,
      d.price,
      d.price_range,
      d.rating_avg as rating,
      d.review_count,
      d.must_order,
      d.display_url as image_url,
      d.media_rights_status,
      d.image_quality_score,
      d.hero_eligible,
      d.perceptual_hash,
      d.image_sha256,
      d.food_type,
      coalesce(
        nullif(trim(d.perceptual_hash), ''),
        nullif(trim(d.image_sha256), ''),
        d.display_url
      ) as dedupe_key
    from candidate_venues cv
    cross join lateral (
      select
        d0.*,
        public.catalog_display_image_url(
          d0.image_url, d0.media_approved_for_display, d0.media_rights_status, d0.media_source_url
        ) as display_url
      from public.dishes d0
      where d0.venue_id = cv.venue_id
        and d0.archived_at is null
        and not d0.merchant_draft
        and d0.media_approved_for_display = true
        and d0.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
        and (cv.venue_logo_url is null or d0.image_url <> cv.venue_logo_url)
        and public.dish_is_consumer_publishable_r32(
          d0.id, d0.venue_id, d0.archived_at, d0.merchant_draft,
          d0.menu_approved_for_display, d0.menu_rights_status, d0.menu_source_url,
          d0.canonical_dish_id, d0.variant_id, d0.image_sha256
        )
        and public.catalog_display_image_url(
          d0.image_url, d0.media_approved_for_display, d0.media_rights_status, d0.media_source_url
        ) is not null
        and (
          cardinality(v_dietary) = 0
          or not exists (
            select 1
            from unnest(v_dietary) as req(flag)
            where not exists (
              select 1
              from public.dish_dietary_flags ddf
              join public.dietary_flags df on df.id = ddf.dietary_flag_id
              where ddf.dish_id = d0.id
                and df.slug::text = req.flag
            )
          )
        )
      order by
        coalesce(d0.hero_eligible, true) desc,
        coalesce(d0.image_quality_score, 50) desc,
        d0.must_order desc,
        d0.rating_avg desc,
        d0.review_count desc,
        d0.id
      limit greatest(v_dishes_per_stall + 8, 24)
    ) d
  ),
  deduped as (
    select
      gd.*,
      row_number() over (
        partition by gd.venue_id, gd.dedupe_key
        order by
          coalesce(gd.hero_eligible, true) desc,
          coalesce(gd.image_quality_score, 50) desc,
          gd.must_order desc,
          gd.rating desc,
          gd.review_count desc,
          gd.dish_id
      ) as dup_rn
    from genuine_dishes gd
  ),
  counted_stalls as (
    select
      dd.*,
      count(*) over (partition by dd.venue_id)::integer as stall_photo_count,
      row_number() over (
        partition by dd.venue_id
        order by
          coalesce(dd.hero_eligible, true) desc,
          coalesce(dd.image_quality_score, 50) desc,
          dd.must_order desc,
          dd.rating desc,
          dd.review_count desc,
          dd.dish_id
      ) as stall_dish_rn
    from deduped dd
    where dd.dup_rn = 1
  ),
  top_stalls as (
    select
      cs.venue_id,
      row_number() over (
        order by
          cs.stall_photo_count desc,
          (cs.venue_cover_url is not null) desc,
          coalesce(cs.google_rating, 0) desc,
          coalesce(cs.google_review_count, 0) desc,
          cs.distance_meters asc,
          cs.venue_id
      ) as stall_rn
    from counted_stalls cs
    where cs.stall_dish_rn = 1
      and cs.stall_photo_count >= 5
    limit v_stall_limit
  )
  select
    cs.venue_id,
    cs.venue_name,
    cs.venue_logo_url,
    cs.venue_cover_url,
    cs.venue_cover_rights_status,
    cs.building_id,
    cs.building_name,
    cs.address,
    cs.unit_number,
    cs.floor,
    cs.planning_area,
    cs.cuisine_tags,
    cs.google_rating,
    cs.google_review_count,
    cs.venue_latitude,
    cs.venue_longitude,
    cs.distance_meters,
    cs.dish_id,
    cs.dish_name,
    cs.price,
    cs.price_range,
    cs.rating,
    cs.review_count,
    cs.must_order,
    cs.image_url,
    cs.media_rights_status,
    cs.image_quality_score,
    cs.hero_eligible,
    cs.perceptual_hash,
    cs.image_sha256,
    cs.food_type,
    coalesce(
      (
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = cs.dish_id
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
    cs.stall_photo_count
  from counted_stalls cs
  join top_stalls ts on ts.venue_id = cs.venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = cs.dish_id
  where cs.stall_dish_rn <= v_dishes_per_stall
  order by ts.stall_rn asc, cs.stall_dish_rn asc;
end;
$$;

revoke all on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer
) from public;
grant execute on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer
) to anon, authenticated;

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
