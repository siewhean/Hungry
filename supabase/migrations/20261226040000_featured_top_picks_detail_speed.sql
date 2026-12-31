-- smoke: supabase/smoke/featured_top_picks_detail_speed.sql
-- Phase 1 (/goal speed pass): Optimize Featured (Tampines/lim20/halal), Top Picks (dietary),
--   Discovery Feed, Area Venue Count, Stall Refinements, Stall Menu Page, and Venue Detail.
--   1. Create app_private.featured_venue_dietary_candidates (GiST on (dietary_slug, location))
--      and partial index public.idx_dishes_featured_stage_b_v1 so dietary Featured runs in <250ms
--      and Stage B uses LATERAL top-N per candidate venue instead of scanning mega-chain menus.
--   2. Speed up get_top_picks_nearby_v1 single-flag dietary check via EXISTS PK seek.
--   3. Speed up get_discovery_feed_by_location by capping candidate_limit and top-20 dishes/venue
--      before evaluating dish_images LATERAL and publishability checks.
--   4. Create app_private.building_venue_counts (~14k rows, GiST) so count_venues_in_area runs
--      in <25ms with exact parity against venues JOIN buildings.
--   5. Rewrite get_stall_refinements to read sibling venues from catalog_raw_venue_cards (active
--      release) and include image_url, logo_url, rating directly (fallback to venues if absent).
--   6. Batch dietary flags & gallery images per page in app_private.stall_menu_rows and switch
--      get_venue_detail embedded dishes from search_dishes to stall_menu_rows(..., false).
-- Rollback: supabase/rollbacks/20261226040000_featured_top_picks_detail_speed.down.sql

-- 1a. Pre-filtered Featured venues per dietary slug
create table if not exists app_private.featured_venue_dietary_candidates (
  dietary_slug text not null,
  venue_id text not null references public.venues(id) on delete cascade,
  location geography(Point, 4326) not null,
  approx_photo_count integer not null check (approx_photo_count >= 5),
  updated_at timestamptz not null default now(),
  primary key (dietary_slug, venue_id)
);

create index if not exists idx_fvdc_slug_location_gist
  on app_private.featured_venue_dietary_candidates using gist (dietary_slug, location);

create index if not exists idx_dishes_featured_stage_b_v1
  on public.dishes (
    venue_id,
    (hero_eligible is true) desc,
    (hero_eligible is null) desc,
    image_quality_score desc nulls last,
    must_order desc,
    rating_avg desc,
    review_count desc,
    id
  )
  where archived_at is null
    and not merchant_draft
    and media_approved_for_display = true
    and media_rights_status in (
      'brand_official', 'operator_owned', 'merchant_owned',
      'user_submitted', 'permitted_api', 'licensed'
    )
    and hero_eligible is distinct from false
    and image_url is not null;

-- Update refresh & rebuild functions to keep BOTH featured_venue_candidates and
-- featured_venue_dietary_candidates synchronized atomically.
create or replace function app_private.refresh_featured_venue_candidates(p_venue_ids text[])
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ids text[];
begin
  if p_venue_ids is null or cardinality(p_venue_ids) = 0 then
    return;
  end if;

  select coalesce(array_agg(distinct id), '{}'::text[])
  into v_ids
  from unnest(p_venue_ids) as t(id)
  where id is not null;

  if cardinality(v_ids) = 0 then
    return;
  end if;

  with target_venues as materialized (
    select
      v.id as venue_id,
      coalesce(v.location, b.location) as cand_location,
      nullif(btrim(v.logo_url), '') as logo_url
    from public.venues v
    join public.buildings b on b.id = v.building_id
    where v.id = any(v_ids)
      and coalesce(v.location, b.location) is not null
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
  ),
  eligible_dish_urls as materialized (
    select
      tv.venue_id,
      tv.cand_location,
      d.id as dish_id,
      btrim(d.image_url) as raw_url
    from target_venues tv
    join public.dishes d on d.venue_id = tv.venue_id
    where d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and (tv.logo_url is null or btrim(d.image_url) <> tv.logo_url)
    union all
    select
      tv.venue_id,
      tv.cand_location,
      d.id as dish_id,
      btrim(di.url) as raw_url
    from target_venues tv
    join public.dishes d on d.venue_id = tv.venue_id
    join public.dish_images di on di.dish_id = d.id
    where d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
      and di.hero_eligible is distinct from false
      and di.url is not null
      and btrim(di.url) <> ''
      and (tv.logo_url is null or btrim(di.url) <> tv.logo_url)
  ),
  qualified as materialized (
    select
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from eligible_dish_urls eu
    group by eu.venue_id, eu.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted_all as (
    delete from app_private.featured_venue_candidates fvc
    where fvc.venue_id = any(v_ids)
      and not exists (select 1 from qualified q where q.venue_id = fvc.venue_id)
  ),
  upserted_all as (
    insert into app_private.featured_venue_candidates (venue_id, location, approx_photo_count, updated_at)
    select q.venue_id, q.cand_location, q.approx_photo_count, now()
    from qualified q
    on conflict (venue_id) do update
      set location = excluded.location,
          approx_photo_count = excluded.approx_photo_count,
          updated_at = excluded.updated_at
    where app_private.featured_venue_candidates.location is distinct from excluded.location
       or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count
  ),
  qualified_dietary as materialized (
    select
      df.slug::text as dietary_slug,
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from eligible_dish_urls eu
    join public.dish_dietary_flags ddf on ddf.dish_id = eu.dish_id
    join public.dietary_flags df on df.id = ddf.dietary_flag_id
    group by df.slug::text, eu.venue_id, eu.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted_dietary as (
    delete from app_private.featured_venue_dietary_candidates fvdc
    where fvdc.venue_id = any(v_ids)
      and not exists (
        select 1 from qualified_dietary qd
        where qd.dietary_slug = fvdc.dietary_slug
          and qd.venue_id = fvdc.venue_id
      )
  )
  insert into app_private.featured_venue_dietary_candidates (dietary_slug, venue_id, location, approx_photo_count, updated_at)
  select qd.dietary_slug, qd.venue_id, qd.cand_location, qd.approx_photo_count, now()
  from qualified_dietary qd
  on conflict (dietary_slug, venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
        updated_at = excluded.updated_at
  where app_private.featured_venue_dietary_candidates.location is distinct from excluded.location
     or app_private.featured_venue_dietary_candidates.approx_photo_count is distinct from excluded.approx_photo_count;
end;
$$;

create or replace function app_private.rebuild_featured_venue_candidates()
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_count integer;
begin
  with eligible_dish_urls as materialized (
    select
      v.id as venue_id,
      coalesce(v.location, b.location) as cand_location,
      d.id as dish_id,
      btrim(d.image_url) as raw_url
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = v.building_id
    where d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and coalesce(v.location, b.location) is not null
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and (nullif(btrim(v.logo_url), '') is null or btrim(d.image_url) <> btrim(v.logo_url))
    union all
    select
      v.id as venue_id,
      coalesce(v.location, b.location) as cand_location,
      d.id as dish_id,
      btrim(di.url) as raw_url
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = v.building_id
    join public.dish_images di on di.dish_id = d.id
    where d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
      and di.hero_eligible is distinct from false
      and di.url is not null
      and btrim(di.url) <> ''
      and coalesce(v.location, b.location) is not null
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and (nullif(btrim(v.logo_url), '') is null or btrim(di.url) <> btrim(v.logo_url))
  ),
  qualified as materialized (
    select
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from eligible_dish_urls eu
    group by eu.venue_id, eu.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted_all as (
    delete from app_private.featured_venue_candidates fvc
    where not exists (select 1 from qualified q where q.venue_id = fvc.venue_id)
  ),
  upserted_all as (
    insert into app_private.featured_venue_candidates (venue_id, location, approx_photo_count, updated_at)
    select q.venue_id, q.cand_location, q.approx_photo_count, now()
    from qualified q
    on conflict (venue_id) do update
      set location = excluded.location,
          approx_photo_count = excluded.approx_photo_count,
          updated_at = excluded.updated_at
    where app_private.featured_venue_candidates.location is distinct from excluded.location
       or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count
  ),
  qualified_dietary as materialized (
    select
      df.slug::text as dietary_slug,
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from eligible_dish_urls eu
    join public.dish_dietary_flags ddf on ddf.dish_id = eu.dish_id
    join public.dietary_flags df on df.id = ddf.dietary_flag_id
    group by df.slug::text, eu.venue_id, eu.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted_dietary as (
    delete from app_private.featured_venue_dietary_candidates fvdc
    where not exists (
      select 1 from qualified_dietary qd
      where qd.dietary_slug = fvdc.dietary_slug
        and qd.venue_id = fvdc.venue_id
    )
  )
  insert into app_private.featured_venue_dietary_candidates (dietary_slug, venue_id, location, approx_photo_count, updated_at)
  select qd.dietary_slug, qd.venue_id, qd.cand_location, qd.approx_photo_count, now()
  from qualified_dietary qd
  on conflict (dietary_slug, venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
        updated_at = excluded.updated_at
  where app_private.featured_venue_dietary_candidates.location is distinct from excluded.location
     or app_private.featured_venue_dietary_candidates.approx_photo_count is distinct from excluded.approx_photo_count;

  select count(*)::integer into v_count from app_private.featured_venue_candidates;
  return v_count;
end;
$$;

revoke all on function app_private.refresh_featured_venue_candidates(text[]) from public;
revoke all on function app_private.rebuild_featured_venue_candidates() from public;

-- Triggers on public.dish_dietary_flags to keep dietary candidate index real-time
create or replace function app_private.trg_fvdc_ddf_ins()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ids text[];
begin
  select coalesce(array_agg(distinct d.venue_id), '{}'::text[])
  into v_ids
  from new_rows n
  join public.dishes d on d.id = n.dish_id;

  perform app_private.refresh_featured_venue_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_fvdc_ddf_del()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ids text[];
begin
  select coalesce(array_agg(distinct d.venue_id), '{}'::text[])
  into v_ids
  from old_rows o
  join public.dishes d on d.id = o.dish_id;

  perform app_private.refresh_featured_venue_candidates(v_ids);
  return null;
end;
$$;

drop trigger if exists trg_fvdc_ddf_ins on public.dish_dietary_flags;
create trigger trg_fvdc_ddf_ins
  after insert on public.dish_dietary_flags
  referencing new table as new_rows
  for each statement
  execute function app_private.trg_fvdc_ddf_ins();

drop trigger if exists trg_fvdc_ddf_del on public.dish_dietary_flags;
create trigger trg_fvdc_ddf_del
  after delete on public.dish_dietary_flags
  referencing old table as old_rows
  for each statement
  execute function app_private.trg_fvdc_ddf_del();

-- Populate featured_venue_dietary_candidates right away
select app_private.rebuild_featured_venue_candidates();
analyze app_private.featured_venue_candidates;
analyze app_private.featured_venue_dietary_candidates;

-- 1b. Optimized get_featured_stalls_nearby_v1 (dietary GiST + LATERAL Stage B top-N)
create or replace function public.get_featured_stalls_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}'::text[],
  p_stall_limit integer default 12,
  p_dishes_per_stall integer default 12,
  p_exclude_venue_ids text[] default '{}'::text[]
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
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 500), 25000);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 12), 1), 24);
  v_dishes_per_stall integer := least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20);
  v_dietary text[] := coalesce(array(select distinct btrim(x) from unnest(coalesce(p_dietary_flags, '{}'::text[])) x where nullif(btrim(x), '') is not null), '{}'::text[]);
  v_exclude_ids text[] := coalesce(p_exclude_venue_ids, '{}'::text[]);
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
  v_stage_b_cap integer := least(greatest(least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20) * 2 + 8, 28), 44);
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
  with seed_venues as (
    select f.venue_id, f.location as cand_location, f.approx_photo_count
    from (
      select fc.venue_id, fc.location, fc.approx_photo_count
      from app_private.featured_venue_candidates fc
      where v_dietary_count = 0
        and st_dwithin(fc.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fc.venue_id = any(v_exclude_ids)))
      order by fc.location <-> v_point
      limit 160
    ) f
    union all
    select f1.venue_id, f1.location as cand_location, f1.approx_photo_count
    from (
      select fd.venue_id, fd.location, fd.approx_photo_count
      from app_private.featured_venue_dietary_candidates fd
      where v_dietary_count = 1
        and fd.dietary_slug = v_dietary[1]
        and st_dwithin(fd.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fd.venue_id = any(v_exclude_ids)))
      order by fd.location <-> v_point
      limit 160
    ) f1
    union all
    select fm.venue_id, fm.cand_location, fm.approx_photo_count
    from (
      select
        fd.venue_id,
        fc.location as cand_location,
        min(fd.approx_photo_count)::integer as approx_photo_count
      from app_private.featured_venue_dietary_candidates fd
      join app_private.featured_venue_candidates fc on fc.venue_id = fd.venue_id
      where v_dietary_count >= 2
        and fd.dietary_slug = any(v_dietary)
        and st_dwithin(fd.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (fd.venue_id = any(v_exclude_ids)))
      group by fd.venue_id, fc.location
      having count(*) = v_dietary_count
      order by fc.location <-> v_point
      limit 200
    ) fm
  ),
  nearby_venues as materialized (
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
      nv.is_open,
      sv.approx_photo_count
    from seed_venues sv
    join public.venues nv on nv.id = sv.venue_id
    join public.buildings b on b.id = nv.building_id
    where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
    order by distance_meters asc, nv.id
    limit case when v_dietary_count <= 1 then 120 else 160 end
  ),
  stage_a_urls as (
    select
      nv.venue_id,
      btrim(d.image_url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    where v_dietary_count >= 2
      and d.archived_at is null
      and not d.merchant_draft
      and d.media_approved_for_display = true
      and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and d.hero_eligible is distinct from false
      and d.image_url is not null
      and btrim(d.image_url) <> ''
      and (nv.venue_logo_url is null or btrim(d.image_url) <> nv.venue_logo_url)
      and (
        select count(*)
        from public.dish_dietary_flags ddf
        where ddf.dish_id = d.id
          and ddf.dietary_flag_id = any(v_dietary_ids)
      ) = v_dietary_count
    union all
    select
      nv.venue_id,
      btrim(di.url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    join public.dish_images di on di.dish_id = d.id
    where v_dietary_count >= 2
      and d.archived_at is null
      and not d.merchant_draft
      and di.media_approved_for_display = true
      and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
      and di.hero_eligible is distinct from false
      and di.url is not null
      and btrim(di.url) <> ''
      and (nv.venue_logo_url is null or btrim(di.url) <> nv.venue_logo_url)
      and (
        select count(*)
        from public.dish_dietary_flags ddf
        where ddf.dish_id = d.id
          and ddf.dietary_flag_id = any(v_dietary_ids)
      ) = v_dietary_count
  ),
  qualified_venue_counts as (
    select
      nv.venue_id,
      nv.approx_photo_count
    from nearby_venues nv
    where v_dietary_count <= 1
    union all
    select
      sau.venue_id,
      count(distinct sau.raw_url)::integer as approx_photo_count
    from stage_a_urls sau
    where v_dietary_count >= 2
    group by sau.venue_id
    having count(distinct sau.raw_url) >= 5
  ),
  candidate_venues as materialized (
    select
      nv.venue_id,
      nv.venue_name,
      nv.venue_logo_url,
      nv.venue_cover_url,
      nv.venue_cover_rights_status,
      nv.building_id,
      nv.building_name,
      nv.address,
      nv.unit_number,
      nv.floor,
      nv.planning_area,
      nv.cuisine_tags,
      nv.google_rating,
      nv.google_review_count,
      nv.venue_latitude,
      nv.venue_longitude,
      nv.distance_meters,
      nv.operating_hours,
      nv.is_open,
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
    limit least(greatest(v_stall_limit + 4, 14), 28)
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
      dp.dish_id,
      dp.dish_name,
      dp.price,
      dp.price_range,
      dp.rating,
      dp.review_count,
      dp.must_order,
      dp.display_url,
      dp.rights_status,
      dp.quality_score,
      dp.hero_ok,
      dp.phash,
      dp.image_sha256,
      dp.food_type,
      2 as src_rank,
      0 as sort_order
    from candidate_venues cv
    cross join lateral (
      select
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
        d.food_type
      from public.dishes d
      where d.venue_id = cv.venue_id
        and d.archived_at is null
        and not d.merchant_draft
        and d.media_approved_for_display = true
        and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
        and d.hero_eligible is distinct from false
        and d.image_url is not null
        and (cv.venue_logo_url is null or btrim(d.image_url) <> cv.venue_logo_url)
        and (
          v_dietary_count = 0
          or (v_dietary_count = 1 and exists (
            select 1 from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
          ))
          or (v_dietary_count >= 2 and (
            select count(*) from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
          ) = v_dietary_count)
        )
        and public.catalog_display_image_url(
          d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
        ) is not null
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
      order by
        (d.hero_eligible is true) desc,
        (d.hero_eligible is null) desc,
        d.image_quality_score desc nulls last,
        d.must_order desc,
        d.rating_avg desc,
        d.review_count desc,
        d.id
      limit v_stage_b_cap
    ) dp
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
      dg.dish_id,
      dg.dish_name,
      dg.price,
      dg.price_range,
      dg.rating,
      dg.review_count,
      dg.must_order,
      dg.display_url,
      dg.rights_status,
      dg.quality_score,
      dg.hero_ok,
      dg.phash,
      dg.image_sha256,
      dg.food_type,
      1 as src_rank,
      dg.sort_order
    from candidate_venues cv
    cross join lateral (
      select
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
        di.sort_order
      from public.dishes d
      join public.dish_images di on di.dish_id = d.id
      where d.venue_id = cv.venue_id
        and d.archived_at is null
        and not d.merchant_draft
        and di.media_approved_for_display = true
        and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
        and di.hero_eligible is distinct from false
        and (cv.venue_logo_url is null or btrim(di.url) <> cv.venue_logo_url)
        and (
          v_dietary_count = 0
          or (v_dietary_count = 1 and exists (
            select 1 from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
          ))
          or (v_dietary_count >= 2 and (
            select count(*) from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
          ) = v_dietary_count)
        )
        and public.catalog_display_image_url(
          di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
        ) is not null
        and public.dish_is_consumer_publishable_r32(
          d.id, d.venue_id, d.archived_at, d.merchant_draft,
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
          d.canonical_dish_id, d.variant_id, d.image_sha256
        )
      order by
        (di.hero_eligible is true) desc,
        (di.hero_eligible is null) desc,
        di.image_quality_score desc nulls last,
        di.sort_order asc,
        d.rating_avg desc,
        d.id
      limit 32
    ) dg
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
  double precision, double precision, integer, text[], integer, integer, text[]
) from public;
grant execute on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer, text[]
) to anon, authenticated, service_role;

-- 2. Optimized get_top_picks_nearby_v1 (EXISTS PK seek for single dietary flag)
create or replace function public.get_top_picks_nearby_v1(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 1000,
  p_meal_slot text default 'lunch'::text,
  p_dietary_flags text[] default '{}'::text[],
  p_max_price numeric default null::numeric,
  p_exclude_dish_ids text[] default '{}'::text[],
  p_per_stall_limit integer default 3,
  p_limit integer default 36
)
returns table(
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
      select v_raw.venue_id, v_raw.distance_meters
      from (
        select k.id as venue_id, st_distance(k.location, v_point)::integer as distance_meters
        from public.venues k
        join public.buildings b on b.id = k.building_id
        where k.location is not null
          and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
          and st_dwithin(k.location, v_point, v_retrieval_radius)
          and not b.is_closed_today
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
          and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
        union all
        select k.id as venue_id, st_distance(b.location, v_point)::integer as distance_meters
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
      select pick.dish_id, nv.distance_meters
      from eligible_venues nv
      cross join lateral (
        select cand.dish_id
        from (
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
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
          select d.id as dish_id, d.must_order, d.is_featured, d.rating_avg, d.review_count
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
        order by cand.must_order desc, cand.is_featured desc, cand.rating_avg desc, cand.review_count desc, cand.dish_id
        limit v_per_stall
      ) pick
      limit (v_limit * 2)
    ),
    top_rows as materialized (
      select
        d.id as dish_id, d.name as dish_name, k.id as venue_id, k.name as venue_name,
        nullif(trim(k.logo_url), '') as venue_logo_url, k.building_id, b.name as building_name,
        coalesce(k.planning_area, b.planning_area) as planning_area,
        nullif(trim(k.operating_hours), '') as operating_hours, k.is_open,
        coalesce(k.latitude, b.latitude) as venue_latitude,
        coalesce(k.longitude, b.longitude) as venue_longitude,
        case when k.location is not null then 'venue' else 'building' end as coordinate_source,
        pk.distance_meters, d.price, d.price_range, d.rating_avg as rating, d.review_count,
        d.image_url as raw_image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url,
        d.food_type, d.food_category, d.course, d.meal_slots, d.is_standalone_meal, d.is_sharing_bundle,
        d.meal_classification_source, d.meal_classification_confidence,
        coalesce(d.availability_flags, '{}'::text[]) as availability_flags
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      join public.venues k on k.id = d.venue_id
      join public.buildings b on b.id = k.building_id
      order by pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
      limit v_limit
    )
    select
      tr.dish_id, tr.dish_name, tr.venue_id, tr.venue_name, tr.venue_logo_url,
      tr.building_id, tr.building_name, tr.planning_area, tr.operating_hours, tr.is_open,
      tr.venue_latitude, tr.venue_longitude, tr.coordinate_source, tr.distance_meters,
      tr.price, tr.price_range, tr.rating, tr.review_count,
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
      tr.food_type, tr.food_category, tr.course, tr.meal_slots, tr.is_standalone_meal, tr.is_sharing_bundle,
      tr.meal_classification_source, tr.meal_classification_confidence, tr.availability_flags,
      coalesce((
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = tr.dish_id
      ), '{}'::text[]) as dietary_flags,
      case when dtv.dish_id is not null then jsonb_build_object(
        'sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour,
        'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic
      ) else null::jsonb end as taste_vector,
      case when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      tr.media_rights_status
    from top_rows tr
    left join public.dish_taste_vectors dtv on dtv.dish_id = tr.dish_id
    order by tr.distance_meters asc, tr.rating desc nulls last, tr.review_count desc, tr.dish_id;
  else
    return query
    with eligible_venues as materialized (
      select k.id as venue_id, st_distance(k.location, v_point)::integer as distance_meters
      from public.venues k
      join public.buildings b on b.id = k.building_id
      where k.location is not null
        and coalesce(k.operating_status, 'open_permanently') = 'open_permanently'
        and st_dwithin(k.location, v_point, v_retrieval_radius)
        and not b.is_closed_today
        and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = k.id)
        and not public.catalog_entity_has_whole_hold_r32('venue', k.id)
      union all
      select k.id as venue_id, st_distance(b.location, v_point)::integer as distance_meters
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
      select d.id as dish_id, d.venue_id, nv.distance_meters, d.must_order, d.is_featured, d.rating_avg, d.review_count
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
          (v_dietary_count = 1 and exists (
            select 1 from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
          ))
          or (v_dietary_count >= 2 and (
            select count(*) from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
          ) = v_dietary_count)
        )
      union all
      select d.id as dish_id, d.venue_id, nv.distance_meters, d.must_order, d.is_featured, d.rating_avg, d.review_count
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
          (v_dietary_count = 1 and exists (
            select 1 from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = v_dietary_ids[1]
          ))
          or (v_dietary_count >= 2 and (
            select count(*) from public.dish_dietary_flags ddf
            where ddf.dish_id = d.id and ddf.dietary_flag_id = any(v_dietary_ids)
          ) = v_dietary_count)
        )
    ),
    published_candidates as (
      select
        cc.dish_id, cc.distance_meters, cc.rating_avg, cc.review_count,
        row_number() over (
          partition by cc.venue_id
          order by cc.must_order desc, cc.is_featured desc, cc.rating_avg desc, cc.review_count desc, cc.dish_id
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
      select pc.dish_id, pc.distance_meters
      from published_candidates pc
      where pc.stall_rn <= v_per_stall
      order by pc.distance_meters asc, pc.rating_avg desc nulls last, pc.review_count desc, pc.dish_id
      limit v_limit
    )
    select
      d.id as dish_id, d.name as dish_name, k.id as venue_id, k.name as venue_name,
      nullif(trim(k.logo_url), '') as venue_logo_url, k.building_id, b.name as building_name,
      coalesce(k.planning_area, b.planning_area) as planning_area,
      nullif(trim(k.operating_hours), '') as operating_hours, k.is_open,
      coalesce(k.latitude, b.latitude) as venue_latitude,
      coalesce(k.longitude, b.longitude) as venue_longitude,
      case when k.location is not null then 'venue' else 'building' end as coordinate_source,
      ti.distance_meters, d.price, d.price_range, d.rating_avg as rating, d.review_count,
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
      d.food_type, d.food_category, d.course, d.meal_slots, d.is_standalone_meal, d.is_sharing_bundle,
      d.meal_classification_source, d.meal_classification_confidence,
      coalesce(d.availability_flags, '{}'::text[]) as availability_flags,
      coalesce((
        select array_agg(df.slug::text order by df.slug::text)
        from public.dish_dietary_flags ddf
        join public.dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = d.id
      ), '{}'::text[]) as dietary_flags,
      case when dtv.dish_id is not null then jsonb_build_object(
        'sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour,
        'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic
      ) else null::jsonb end as taste_vector,
      case when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric end as taste_confidence,
      coalesce(dtv.source, 'default') as taste_source,
      d.media_rights_status
    from top_ids ti
    join public.dishes d on d.id = ti.dish_id
    join public.venues k on k.id = d.venue_id
    join public.buildings b on b.id = k.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    order by ti.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id;
  end if;
end;
$$;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated, service_role;

-- 3. Optimized get_discovery_feed_by_location (cap candidate_limit & top-20 dishes/venue)
create or replace function public.get_discovery_feed_by_location(
  p_area_name text default null::text,
  p_lat double precision default null::double precision,
  p_lng double precision default null::double precision,
  p_radius_meters integer default 3000,
  p_limit integer default 50,
  p_building_id text default null::text
)
returns table(
  venue_id text, venue_name text, venue_logo_url text, building_id text, building_name text,
  planning_area text, is_open boolean, operating_hours text, distance_meters integer,
  top_dish_id text, top_dish_name text, top_dish_image text, top_dish_rating numeric,
  top_dish_review_count integer, top_dish_price numeric, top_dish_price_basis text,
  cuisine_tags text[], rank_score double precision
)
language plpgsql
security definer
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
  v_candidate_limit integer := least(greatest(v_limit * 2, 24), 70);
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
      v.id, v.name, nullif(trim(v.logo_url), '') as venue_logo_url, v.building_id,
      b.name as building_name, coalesce(v.planning_area, b.planning_area) as planning_area,
      v.is_open, nullif(trim(v.operating_hours), '') as operating_hours,
      v.cuisine_tags, b.is_closed_today, pm.request_distance_meters,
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
    where coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = v.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', v.id)
    order by coalesce(v.building_id = p_building_id, false) desc,
      pm.request_distance_meters asc nulls last, v.id
    limit v_candidate_limit
  ), candidates as (
    select
      cv.id as venue_id, cv.name as venue_name, cv.venue_logo_url, cv.building_id,
      cv.building_name, cv.planning_area, cv.is_open, cv.operating_hours,
      coalesce(cv.request_distance_meters, 0)::integer as distance_meters,
      top_dish.id as top_dish_id, top_dish.name as top_dish_name,
      coalesce(top_dish.approved_image, top_dish.primary_image, cv.venue_image, cv.building_image) as top_dish_image,
      top_dish.rating_avg as top_dish_rating, top_dish.review_count as top_dish_review_count,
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
      select q.id, q.name, q.rating_avg, q.review_count, q.price, q.price_confidence,
        q.approved_image, q.primary_image,
        count(*) over () as eligible_dishes
      from (
        select
          o.id, o.name, o.rating_avg, o.review_count, o.price, o.price_confidence,
          (
            select public.catalog_display_image_url(
              di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
            )
            from public.dish_images di
            where di.dish_id = o.id
              and di.media_approved_for_display = true
              and public.catalog_display_image_url(
                di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
              ) is not null
            order by di.sort_order, di.id
            limit 1
          ) as approved_image,
          public.catalog_display_image_url(
            o.image_url, o.media_approved_for_display, o.media_rights_status, o.media_source_url
          ) as primary_image
        from (
          select d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
            d.venue_id, d.archived_at, d.merchant_draft, d.menu_approved_for_display,
            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,
            d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
          from public.dishes d
          where d.venue_id = cv.id
            and d.archived_at is null
            and not d.merchant_draft
            and d.price > 0
          order by
            (d.media_approved_for_display and d.image_url is not null) desc,
            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
          limit 20
        ) o
        where public.dish_is_consumer_publishable_r32(
          o.id, o.venue_id, o.archived_at, o.merchant_draft,
          o.menu_approved_for_display, o.menu_rights_status, o.menu_source_url,
          o.canonical_dish_id, o.variant_id, o.image_sha256
        )
        limit 8
      ) q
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

-- 4. Derived building_venue_counts table for instant count_venues_in_area
create table if not exists app_private.building_venue_counts (
  building_id text primary key references public.buildings(id) on delete cascade,
  location geography(Point, 4326) not null,
  venue_count integer not null check (venue_count > 0)
);

create index if not exists idx_building_venue_counts_location_gist
  on app_private.building_venue_counts using gist (location);

create or replace function app_private.refresh_building_venue_counts(p_building_ids text[])
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ids text[];
begin
  if p_building_ids is null or cardinality(p_building_ids) = 0 then
    return;
  end if;

  select coalesce(array_agg(distinct id), '{}'::text[])
  into v_ids
  from unnest(p_building_ids) as t(id)
  where id is not null;

  if cardinality(v_ids) = 0 then
    return;
  end if;

  with counts as materialized (
    select b.id as building_id, b.location, count(v.id)::integer as venue_count
    from public.buildings b
    join public.venues v on v.building_id = b.id
    where b.id = any(v_ids)
      and b.location is not null
    group by b.id, b.location
  ),
  deleted as (
    delete from app_private.building_venue_counts bvc
    where bvc.building_id = any(v_ids)
      and not exists (select 1 from counts c where c.building_id = bvc.building_id)
  )
  insert into app_private.building_venue_counts (building_id, location, venue_count)
  select c.building_id, c.location, c.venue_count
  from counts c
  on conflict (building_id) do update
    set location = excluded.location,
        venue_count = excluded.venue_count
  where app_private.building_venue_counts.location is distinct from excluded.location
     or app_private.building_venue_counts.venue_count is distinct from excluded.venue_count;
end;
$$;

revoke all on function app_private.refresh_building_venue_counts(text[]) from public;

create or replace function app_private.trg_bvc_venues_ins()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform app_private.refresh_building_venue_counts(
    (select coalesce(array_agg(distinct n.building_id), '{}'::text[]) from new_rows n)
  );
  return null;
end;
$$;

create or replace function app_private.trg_bvc_venues_upd()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform app_private.refresh_building_venue_counts(
    (
      select coalesce(array_agg(distinct chg.building_id), '{}'::text[])
      from (
        select n.building_id from new_rows n join old_rows o on o.id = n.id
        where o.building_id is distinct from n.building_id
        union
        select o.building_id from old_rows o join new_rows n on n.id = o.id
        where o.building_id is distinct from n.building_id
      ) chg
    )
  );
  return null;
end;
$$;

create or replace function app_private.trg_bvc_venues_del()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform app_private.refresh_building_venue_counts(
    (select coalesce(array_agg(distinct o.building_id), '{}'::text[]) from old_rows o)
  );
  return null;
end;
$$;

create or replace function app_private.trg_bvc_buildings_upd()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform app_private.refresh_building_venue_counts(
    (
      select coalesce(array_agg(distinct n.id), '{}'::text[])
      from new_rows n join old_rows o on o.id = n.id
      where o.location is distinct from n.location
    )
  );
  return null;
end;
$$;

drop trigger if exists trg_bvc_venues_ins on public.venues;
create trigger trg_bvc_venues_ins
  after insert on public.venues
  referencing new table as new_rows
  for each statement
  execute function app_private.trg_bvc_venues_ins();

drop trigger if exists trg_bvc_venues_upd on public.venues;
create trigger trg_bvc_venues_upd
  after update on public.venues
  referencing old table as old_rows new table as new_rows
  for each statement
  execute function app_private.trg_bvc_venues_upd();

drop trigger if exists trg_bvc_venues_del on public.venues;
create trigger trg_bvc_venues_del
  after delete on public.venues
  referencing old table as old_rows
  for each statement
  execute function app_private.trg_bvc_venues_del();

drop trigger if exists trg_bvc_buildings_upd on public.buildings;
create trigger trg_bvc_buildings_upd
  after update on public.buildings
  referencing old table as old_rows new table as new_rows
  for each statement
  execute function app_private.trg_bvc_buildings_upd();

insert into app_private.building_venue_counts (building_id, location, venue_count)
select b.id, b.location, count(v.id)::integer
from public.buildings b
join public.venues v on v.building_id = b.id
where b.location is not null
group by b.id, b.location
on conflict (building_id) do update
  set location = excluded.location,
      venue_count = excluded.venue_count;

analyze app_private.building_venue_counts;

create or replace function public.count_venues_in_area(
  p_lat double precision,
  p_lng double precision,
  p_radius_meters integer default 3000
)
returns integer
language sql
security definer
set search_path = public, extensions, pg_temp
as $$
  select coalesce(sum(bvc.venue_count), 0)::integer
  from app_private.building_venue_counts bvc
  where p_lat is not null
    and p_lng is not null
    and (
      nullif(p_radius_meters, 0) is null
      or st_dwithin(
        bvc.location,
        st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
        p_radius_meters
      )
    );
$$;

-- 5. Fast get_stall_refinements reading active catalog_raw_venue_cards (embeds image/logo/rating)
create or replace function public.get_stall_refinements(p_venue_id text)
returns table(neighbors jsonb, start_here jsonb, sold_out_until timestamp with time zone, cleaning_until timestamp with time zone)
language sql
security definer
set search_path = pg_catalog, public
as $$
  with active_release as (
    select id from public.catalog_releases where status = 'active' limit 1
  ),
  target as materialized (
    select v.id, v.building_id, v.floor
    from public.venues v
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  raw_siblings as materialized (
    select
      c.id,
      c.name,
      c.unit_number,
      c.floor,
      c.menu_count,
      coalesce(c.image_url, c.representative_dish->>'image_url') as image_url,
      c.logo_url,
      c.quality_rating as rating
    from target t
    cross join active_release ar
    join public.catalog_raw_venue_cards c
      on c.release_id = ar.id and c.building_id = t.building_id and c.id <> t.id
    where not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = c.id
    )
  ),
  fallback_siblings as materialized (
    select
      v.id, v.name, v.unit_number, v.floor,
      0 as menu_count,
      public.catalog_display_image_url(
        v.image_url, v.media_approved_for_display, v.media_rights_status, v.media_source_url
      ) as image_url,
      nullif(btrim(v.logo_url), '') as logo_url,
      v.google_rating as rating
    from target t
    join public.venues v on v.building_id = t.building_id and v.id <> t.id
    where not exists (select 1 from raw_siblings)
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  siblings as materialized (
    select * from raw_siblings
    union all
    select * from fallback_siblings
  ),
  covered as (
    select s.*
    from siblings s
    where s.menu_count > 0
    order by s.menu_count desc, s.name, s.id
    limit 4
  ),
  nearby as (
    select s.*, case when s.floor = t.floor then 0 else 1 end as floor_rank
    from siblings s
    cross join target t
    order by floor_rank, s.unit_number, s.name, s.id
    limit 6
  ),
  singapore_day as (
    select date_trunc('day', now() at time zone 'Asia/Singapore') as start_local
  )
  select
    coalesce((
      select jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'id', n.id,
          'name', n.name,
          'unit_number', n.unit_number,
          'image_url', n.image_url,
          'logo_url', n.logo_url,
          'rating', n.rating
        ))
        order by n.floor_rank, n.unit_number, n.name, n.id
      )
      from nearby n
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(
        jsonb_strip_nulls(jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'unit_number', c.unit_number,
          'image_url', c.image_url,
          'logo_url', c.logo_url,
          'rating', c.rating
        ))
        order by c.menu_count desc, c.name, c.id
      )
      from covered c
    ), '[]'::jsonb),
    (
      select (sg.start_local + interval '1 day') at time zone 'Asia/Singapore'
      where (
        select count(distinct correction.reporter_id)
        from public.catalog_corrections correction
        where correction.venue_id = t.id
          and correction.kind = 'sold_out'
          and correction.dish_id is null
          and correction.status <> 'dismissed'
          and correction.created_at >= sg.start_local at time zone 'Asia/Singapore'
          and correction.created_at <= now()
      ) >= 2
    ),
    (
      select max(closure.ends_at)
      from app_private.verified_building_cleaning_closures closure
      where closure.building_id = t.building_id
        and closure.verified_at <= now()
        and closure.starts_at <= now()
        and closure.ends_at > now()
    )
  from target t cross join singapore_day sg;
$$;

revoke all on function public.get_stall_refinements(text) from public;
grant execute on function public.get_stall_refinements(text) to anon, authenticated, service_role;

-- 6. Fast batched app_private.stall_menu_rows & get_venue_detail
create or replace function app_private.stall_menu_rows(
  p_venue_id text,
  p_after_score double precision,
  p_after_id text,
  p_limit integer,
  p_legacy boolean
)
returns table(dish_id text, rank_score double precision, item jsonb)
language sql
stable
set search_path = pg_catalog, public
as $$
  with page as materialized (
    select l.* from (
      select
        d.id,
        d.venue_id,
        d.building_id,
        d.name,
        d.image_url,
        d.media_approved_for_display,
        d.media_rights_status,
        d.media_source_url,
        d.blurhash,
        d.distance_meters,
        d.rating_avg,
        d.review_count,
        d.price,
        d.price_range,
        d.live_crowd,
        d.taste_tags,
        d.description,
        d.must_order,
        d.availability_flags,
        d.updated_at,
        d.price_confidence,
        d.price_checked_at,
        d.created_at,
        d.dietary_status,
        d.food_type,
        d.course,
        d.cuisine_tags,
        round((0.55::double precision
          + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
          + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
        )::numeric, 6)::double precision as score
      from public.dishes d
      where p_legacy is true
        and d.venue_id = p_venue_id
        and d.archived_at is null
        and not d.merchant_draft
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
        )
      order by round((0.55::double precision
          + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
          + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
        )::numeric, 6)::double precision desc, d.id
      limit least(greatest(p_limit, 1), 51)
    ) l
    where p_legacy is true
      and (p_after_score is null or l.score < p_after_score or (l.score = p_after_score and l.id > p_after_id))
    union all
    select x.* from (
      select
        d.id,
        d.venue_id,
        d.building_id,
        d.name,
        d.image_url,
        d.media_approved_for_display,
        d.media_rights_status,
        d.media_source_url,
        d.blurhash,
        d.distance_meters,
        d.rating_avg,
        d.review_count,
        d.price,
        d.price_range,
        d.live_crowd,
        d.taste_tags,
        d.description,
        d.must_order,
        d.availability_flags,
        d.updated_at,
        d.price_confidence,
        d.price_checked_at,
        d.created_at,
        d.dietary_status,
        d.food_type,
        d.course,
        d.cuisine_tags,
        o.score
      from app_private.stall_menu_order_r10(p_venue_id, p_after_score, p_after_id) with ordinality as o(dish_id, score, ord)
      join public.dishes d on d.id = o.dish_id
      where p_legacy is not true
        and d.archived_at is null
        and not d.merchant_draft
        and public.catalog_menu_is_displayable(
          d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
        )
      order by o.ord
      limit least(greatest(p_limit, 1), 51)
    ) x
    where p_legacy is not true
  ),
  page_flags as materialized (
    select
      ddf.dish_id,
      array_agg(df.slug::text order by df.slug::text) as flags
    from public.dish_dietary_flags ddf
    join public.dietary_flags df on df.id = ddf.dietary_flag_id
    where ddf.dish_id in (select id from page)
    group by ddf.dish_id
  ),
  page_images as materialized (
    select
      di.dish_id,
      array_agg(safe_url order by di.sort_order) as gallery
    from public.dish_images di
    cross join lateral (
      select public.catalog_display_image_url(
        di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
      ) as safe_url
    ) s
    where di.dish_id in (select id from page)
      and s.safe_url is not null
    group by di.dish_id
  )
  select
    p.id,
    p.score,
    jsonb_build_object(
      'id', p.id,
      'dish_id', p.id,
      'venue_id', p.venue_id,
      'building_id', p.building_id,
      'venue_name', v.name,
      'unit_number', v.unit_number,
      'floor', v.floor,
      'name', p.name,
      'image_url', public.catalog_display_image_url(
        p.image_url, p.media_approved_for_display, p.media_rights_status, p.media_source_url
      ),
      'blurhash', p.blurhash,
      'distance_meters', p.distance_meters,
      'rating', p.rating_avg,
      'rating_avg', p.rating_avg,
      'review_count', p.review_count,
      'price', p.price,
      'price_range', p.price_range,
      'live_crowd', p.live_crowd,
      'taste_tags', p.taste_tags,
      'taste_vector', jsonb_build_object(
        'sweet', coalesce(dtv.sweet, 5),
        'spicy', coalesce(dtv.spicy, 5),
        'sour', coalesce(dtv.sour, 5),
        'salty', coalesce(dtv.salty, 5),
        'rich', coalesce(dtv.rich, 5),
        'aromatic', coalesce(dtv.aromatic, 5)
      ),
      'dietary_flags', coalesce(pf.flags, '{}'::text[]),
      'gallery', coalesce(
        pi.gallery,
        case
          when public.catalog_display_image_url(
            p.image_url, p.media_approved_for_display, p.media_rights_status, p.media_source_url
          ) is null then '{}'::text[]
          else array[public.catalog_display_image_url(
            p.image_url, p.media_approved_for_display, p.media_rights_status, p.media_source_url
          )]
        end
      ),
      'description', p.description,
      'must_order', p.must_order,
      'availability_flags', p.availability_flags,
      'reviews', '[]'::jsonb,
      'taste_confidence', case
        when dtv.confidence is null or dtv.source = 'default' then null
        else dtv.confidence
      end,
      'updated_at', p.updated_at,
      'price_basis', case p.price_confidence
        when 'counter_price' then 'counter'
        when 'listed_price' then 'menu'
        when 'delivery_price' then 'delivery'
      end,
      'price_checked_at', coalesce(p.price_checked_at, p.created_at),
      'halal_status', case
        when 'halal' = any(coalesce(pf.flags, '{}'::text[])) then 'yes'
        when p.dietary_status->'flags'->>'halal' in ('yes', 'no') then p.dietary_status->'flags'->>'halal'
        else 'unknown'
      end,
      'food_type', p.food_type,
      'course', p.course,
      'cuisine_tags', (
        select coalesce(array_agg(distinct tag order by tag), '{}'::text[])
        from unnest(p.cuisine_tags || v.cuisine_tags) as tag
      ),
      'rank_score', p.score,
      'cursor_score', p.score,
      'cursor_id', p.id
    )
  from page p
  join public.venues v on v.id = p_venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = p.id
  left join page_flags pf on pf.dish_id = p.id
  left join page_images pi on pi.dish_id = p.id
  order by p.score desc, p.id;
$$;

revoke all on function app_private.stall_menu_rows(text, double precision, text, integer, boolean) from public;
grant execute on function app_private.stall_menu_rows(text, double precision, text, integer, boolean) to anon, authenticated, service_role;

create or replace function public.get_venue_detail(p_venue_id text)
returns table(
  venue_id text, building_id text, name text, unit_number text, floor text,
  is_open boolean, live_crowd text, top_dish_id text, operating_hours text,
  closure_notice text, logo_url text, building jsonb, delivery_links jsonb,
  dishes jsonb, display_image_url text, opening_schedule jsonb,
  latitude double precision, longitude double precision,
  merchant_profile jsonb, active_promotions jsonb, claim_status text
)
language sql
set search_path = public, extensions
as $$
  select
    v.id as venue_id,
    v.building_id,
    v.name,
    v.unit_number,
    v.floor,
    v.is_open,
    v.live_crowd,
    v.top_dish_id,
    v.operating_hours,
    v.closure_notice,
    v.logo_url,
    jsonb_build_object(
      'id', b.id,
      'name', b.name,
      'type', b.building_type,
      'latitude', coalesce(v.latitude, b.latitude),
      'longitude', coalesce(v.longitude, b.longitude),
      'floors', b.floors,
      'venueCount', b.venue_count,
      'isClosedToday', b.is_closed_today,
      'heroDishId', b.hero_dish_id,
      'address', coalesce(v.address, b.address),
      'postalCode', coalesce(v.postal_code, b.postal_code),
      'planningArea', coalesce(v.planning_area, b.planning_area)
    ) as building,
    coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'platform', vdl.platform,
          'nativeUrl', vdl.native_url,
          'webUrl', vdl.web_url,
          'affiliateEligible', vdl.affiliate_eligible
        )
        order by vdl.platform
      )
      from venue_delivery_links vdl
      where vdl.venue_id = v.id
    ), '[]'::jsonb) as delivery_links,
    coalesce((
      select jsonb_agg(m.item order by m.rank_score desc, m.dish_id)
      from app_private.stall_menu_rows(v.id, null, null, 50, false) m
    ), '[]'::jsonb) as dishes,
    public.catalog_display_image_url(
      v.image_url,
      v.media_approved_for_display,
      v.media_rights_status,
      v.media_source_url
    ) as display_image_url,
    v.opening_schedule,
    v.latitude,
    v.longitude,
    (
      select to_jsonb(mp)
      from public.get_public_merchant_profile(v.id) mp
      limit 1
    ) as merchant_profile,
    coalesce((
      select jsonb_agg(to_jsonb(ap))
      from public.list_customer_active_promotions(v.id, null) ap
    ), '[]'::jsonb) as active_promotions,
    app_private.my_merchant_claim_status(v.id) as claim_status
  from venues v
  join buildings b on b.id = v.building_id
  where v.id = p_venue_id
  limit 1;
$$;
