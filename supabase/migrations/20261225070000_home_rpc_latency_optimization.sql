-- smoke: supabase/smoke/home_catalog_evidence.sql
-- Step 5B targeted SQL & index latency optimization:
--   1. Add partial indexes for Featured primary URLs and unclassified Main fallback dishes.
--   2. In get_featured_stalls_nearby_v1: resolve v_dietary_ids uuid[] once, and split Stage A/B
--      primary vs gallery branches into UNION ALL so partial indexes on dishes & dish_images
--      are used cleanly (preserving gallery support, non-inherited metadata, and stall hours).
--   3. In get_top_picks_nearby_v1: resolve v_dietary_ids uuid[] once, iterate eligible_venues
--      in distance_meters ASC order with early cutoff once >= v_limit rows are collected
--      (preserving full distance-tie groups), and split meal_slots vs unclassified Main
--      into indexable UNION ALL branches.
-- Rollback: supabase/rollbacks/20261225070000_home_rpc_latency_optimization.down.sql

create index if not exists idx_dishes_featured_genuine_urls_by_venue
  on public.dishes (venue_id, image_url)
  where archived_at is null
    and not merchant_draft
    and media_approved_for_display = true
    and media_rights_status in (
      'brand_official',
      'operator_owned',
      'merchant_owned',
      'user_submitted',
      'permitted_api',
      'licensed'
    )
    and hero_eligible is distinct from false
    and image_url is not null;

create index if not exists idx_dishes_venue_unclassified_main
  on public.dishes (venue_id)
  where archived_at is null
    and not merchant_draft
    and price > 0
    and meal_slots is null
    and course = 'Main';

-- 1. Optimized Featured Stalls nearby v1
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/get_featured_stalls_nearby_v1',
  60,
  120,
  'Phase 5/Step 5B dedicated Featured Stalls nearby RPC (index-friendly UNION ALL + pre-resolved dietary UUIDs)'
)
on conflict (route) do nothing;

create or replace function public.get_featured_stalls_nearby_v1(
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
  operating_hours text,
  is_open boolean,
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
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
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
      st_distance(coalesce(nv.location, b.location), v_point)::integer as distance_meters,
      nullif(trim(nv.operating_hours), '') as operating_hours,
      nv.is_open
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
  stage_a_urls as (
    select
      nv.venue_id,
      btrim(d.image_url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    where d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and (nv.venue_logo_url is null or btrim(d.image_url) <> nv.venue_logo_url)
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
      nv.venue_id,
      btrim(di.url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    join public.dish_images di on di.dish_id = d.id
    where d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and di.hero_eligible is distinct from false
      and di.url is not null
      and btrim(di.url) <> ''
      and (nv.venue_logo_url is null or btrim(di.url) <> nv.venue_logo_url)
      and (
        v_dietary_count = 0
        or (
          select count(*)
          from public.dish_dietary_flags ddf
          where ddf.dish_id = d.id
            and ddf.dietary_flag_id = any(v_dietary_ids)
        ) = v_dietary_count
      )
  ),
  qualified_venue_counts as (
    select
      sau.venue_id,
      count(distinct sau.raw_url)::integer as approx_photo_count
    from stage_a_urls sau
    group by sau.venue_id
    having count(distinct sau.raw_url) >= 5
  ),
  candidate_venues as materialized (
    select
      nv.*,
      qvc.approx_photo_count
    from nearby_venues nv
    join qualified_venue_counts qvc on qvc.venue_id = nv.venue_id
    order by
      qvc.approx_photo_count desc,
      (nv.venue_cover_url is not null) desc,
      coalesce(nv.google_rating, 0) desc,
      coalesce(nv.google_review_count, 0) desc,
      nv.distance_meters asc,
      nv.venue_id
    limit greatest(v_stall_limit * 2, 24)
  ),
  stage_b_photos as (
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
      cv.operating_hours,
      cv.is_open,
      d.id as dish_id,
      d.name as dish_name,
      d.price,
      d.price_range,
      d.rating_avg as rating,
      d.review_count,
      d.must_order,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as display_url,
      d.media_rights_status as rights_status,
      d.image_quality_score as quality_score,
      d.hero_eligible as hero_ok,
      d.perceptual_hash as phash,
      d.image_sha256 as image_sha256,
      d.food_type,
      2 as src_rank,
      0 as sort_order
    from candidate_venues cv
    join public.dishes d on d.venue_id = cv.venue_id
    where d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and (cv.venue_logo_url is null or btrim(d.image_url) <> cv.venue_logo_url)
      and public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) is not null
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
      cv.operating_hours,
      cv.is_open,
      d.id as dish_id,
      d.name as dish_name,
      d.price,
      d.price_range,
      d.rating_avg as rating,
      d.review_count,
      d.must_order,
      public.catalog_display_image_url(
        di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
      ) as display_url,
      di.media_rights_status as rights_status,
      coalesce(di.image_quality_score, case when btrim(di.url) = btrim(d.image_url) then d.image_quality_score end) as quality_score,
      coalesce(di.hero_eligible, case when btrim(di.url) = btrim(d.image_url) then d.hero_eligible end) as hero_ok,
      coalesce(di.perceptual_hash, case when btrim(di.url) = btrim(d.image_url) then d.perceptual_hash end) as phash,
      case when btrim(di.url) = btrim(d.image_url) then d.image_sha256 end as image_sha256,
      d.food_type,
      1 as src_rank,
      di.sort_order
    from candidate_venues cv
    join public.dishes d on d.venue_id = cv.venue_id
    join public.dish_images di on di.dish_id = d.id
    where d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and di.hero_eligible is distinct from false
      and (cv.venue_logo_url is null or btrim(di.url) <> cv.venue_logo_url)
      and public.catalog_display_image_url(
        di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
      ) is not null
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
  ),
  best_per_dish as (
    select
      sbp.*,
      row_number() over (
        partition by sbp.venue_id, sbp.dish_id
        order by
          (sbp.hero_ok is true) desc,
          (sbp.hero_ok is null) desc,
          sbp.quality_score desc nulls last,
          sbp.src_rank asc,
          sbp.sort_order asc
      ) as img_rn
    from stage_b_photos sbp
    where sbp.hero_ok is distinct from false
  ),
  genuine_dishes as (
    select
      bpd.venue_id,
      bpd.venue_name,
      bpd.venue_logo_url,
      bpd.venue_cover_url,
      bpd.venue_cover_rights_status,
      bpd.building_id,
      bpd.building_name,
      bpd.address,
      bpd.unit_number,
      bpd.floor,
      bpd.planning_area,
      bpd.cuisine_tags,
      bpd.google_rating,
      bpd.google_review_count,
      bpd.venue_latitude,
      bpd.venue_longitude,
      bpd.distance_meters,
      bpd.operating_hours,
      bpd.is_open,
      bpd.dish_id,
      bpd.dish_name,
      bpd.price,
      bpd.price_range,
      bpd.rating,
      bpd.review_count,
      bpd.must_order,
      bpd.display_url as image_url,
      bpd.rights_status as media_rights_status,
      bpd.quality_score as image_quality_score,
      bpd.hero_ok as hero_eligible,
      bpd.phash as perceptual_hash,
      bpd.image_sha256,
      bpd.food_type,
      coalesce(
        nullif(trim(bpd.phash), ''),
        nullif(trim(bpd.image_sha256), ''),
        bpd.display_url
      ) as dedupe_key
    from best_per_dish bpd
    where bpd.img_rn = 1
      and (bpd.venue_logo_url is null or bpd.display_url <> bpd.venue_logo_url)
  ),
  deduped as (
    select
      gd.*,
      row_number() over (
        partition by gd.venue_id, gd.dedupe_key
        order by
          (gd.hero_eligible is true) desc,
          (gd.hero_eligible is null) desc,
          gd.image_quality_score desc nulls last,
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
          (dd.hero_eligible is true) desc,
          (dd.hero_eligible is null) desc,
          dd.image_quality_score desc nulls last,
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
    cs.operating_hours,
    cs.is_open,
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

-- 2. Optimized Top Picks nearby v1 (distance-ordered early cutoff + indexable UNION ALL)
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/get_top_picks_nearby_v1',
  60,
  120,
  'Phase 3/Step 5B multi-dish Top 3 nearby meals RPC (distance-ordered early cutoff)'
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
