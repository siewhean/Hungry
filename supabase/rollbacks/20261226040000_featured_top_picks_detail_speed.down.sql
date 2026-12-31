-- down-loses-data: app_private.featured_venue_dietary_candidates and app_private.building_venue_counts are derived spatial caches rebuilt from public.dishes, public.dish_images, public.dish_dietary_flags, public.venues, and public.buildings; dropping them loses zero authoritative data.
-- Rollback for 20261226040000_featured_top_picks_detail_speed.sql

drop trigger if exists trg_fvdc_ddf_ins on public.dish_dietary_flags;
drop trigger if exists trg_fvdc_ddf_del on public.dish_dietary_flags;
drop function if exists app_private.trg_fvdc_ddf_ins();
drop function if exists app_private.trg_fvdc_ddf_del();
drop table if exists app_private.featured_venue_dietary_candidates;

drop index if exists public.idx_dishes_featured_stage_b_v1;

drop trigger if exists trg_bvc_venues_ins on public.venues;
drop trigger if exists trg_bvc_venues_upd on public.venues;
drop trigger if exists trg_bvc_venues_del on public.venues;
drop trigger if exists trg_bvc_buildings_upd on public.buildings;
drop function if exists app_private.trg_bvc_venues_ins();
drop function if exists app_private.trg_bvc_venues_upd();
drop function if exists app_private.trg_bvc_venues_del();
drop function if exists app_private.trg_bvc_buildings_upd();
drop function if exists app_private.refresh_building_venue_counts(text[]);
drop table if exists app_private.building_venue_counts;


-- Restore app_private.refresh_featured_venue_candidates
CREATE OR REPLACE FUNCTION app_private.refresh_featured_venue_candidates(p_venue_ids text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
  eligible_urls as (
    select
      tv.venue_id,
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
      tv.venue_id,
      tv.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from target_venues tv
    join eligible_urls eu on eu.venue_id = tv.venue_id
    group by tv.venue_id, tv.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted as (
    delete from app_private.featured_venue_candidates fvc
    where fvc.venue_id = any(v_ids)
      and not exists (select 1 from qualified q where q.venue_id = fvc.venue_id)
  )
  insert into app_private.featured_venue_candidates (venue_id, location, approx_photo_count, updated_at)
  select q.venue_id, q.cand_location, q.approx_photo_count, now()
  from qualified q
  on conflict (venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
        updated_at = excluded.updated_at
  where app_private.featured_venue_candidates.location is distinct from excluded.location
     or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count;
end;
$function$
;
revoke all on function app_private.refresh_featured_venue_candidates(text[]) from public;


-- Restore app_private.rebuild_featured_venue_candidates
CREATE OR REPLACE FUNCTION app_private.rebuild_featured_venue_candidates()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_count integer;
begin
  with eligible_urls as (
    select
      d.venue_id,
      btrim(d.image_url) as raw_url
    from public.dishes d
    join public.venues v on v.id = d.venue_id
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
      and (nullif(btrim(v.logo_url), '') is null or btrim(d.image_url) <> btrim(v.logo_url))
    union all
    select
      d.venue_id,
      btrim(di.url) as raw_url
    from public.dishes d
    join public.venues v on v.id = d.venue_id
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
      and (nullif(btrim(v.logo_url), '') is null or btrim(di.url) <> btrim(v.logo_url))
  ),
  qualified as materialized (
    select
      v.id as venue_id,
      coalesce(v.location, b.location) as cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count
    from eligible_urls eu
    join public.venues v on v.id = eu.venue_id
    join public.buildings b on b.id = v.building_id
    where coalesce(v.location, b.location) is not null
      and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    group by v.id, coalesce(v.location, b.location)
    having count(distinct eu.raw_url) >= 5
  ),
  deleted as (
    delete from app_private.featured_venue_candidates fvc
    where not exists (select 1 from qualified q where q.venue_id = fvc.venue_id)
  )
  insert into app_private.featured_venue_candidates (venue_id, location, approx_photo_count, updated_at)
  select q.venue_id, q.cand_location, q.approx_photo_count, now()
  from qualified q
  on conflict (venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
        updated_at = excluded.updated_at
  where app_private.featured_venue_candidates.location is distinct from excluded.location
     or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count;

  select count(*)::integer into v_count from app_private.featured_venue_candidates;
  return v_count;
end;
$function$
;
revoke all on function app_private.rebuild_featured_venue_candidates() from public;


-- Restore public.get_featured_stalls_nearby_v1
CREATE OR REPLACE FUNCTION public.get_featured_stalls_nearby_v1(p_lat double precision, p_lng double precision, p_radius_meters integer DEFAULT 3000, p_dietary_flags text[] DEFAULT '{}'::text[], p_stall_limit integer DEFAULT 12, p_dishes_per_stall integer DEFAULT 12, p_exclude_venue_ids text[] DEFAULT '{}'::text[])
 RETURNS TABLE(venue_id text, venue_name text, venue_logo_url text, venue_cover_url text, venue_cover_rights_status text, building_id text, building_name text, address text, unit_number text, floor text, planning_area text, cuisine_tags text[], google_rating numeric, google_review_count integer, venue_latitude double precision, venue_longitude double precision, distance_meters integer, operating_hours text, is_open boolean, dish_id text, dish_name text, price numeric, price_range text, rating numeric, review_count integer, must_order boolean, image_url text, media_rights_status text, image_quality_score smallint, hero_eligible boolean, perceptual_hash text, image_sha256 text, food_type text, dietary_flags text[], taste_vector jsonb, taste_confidence numeric, stall_photo_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
declare
  v_point geography;
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 500), 25000);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 12), 1), 24);
  v_dishes_per_stall integer := least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20);
  v_dietary text[] := coalesce(p_dietary_flags, '{}'::text[]);
  v_exclude_ids text[] := coalesce(p_exclude_venue_ids, '{}'::text[]);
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
      nv.is_open,
      fvc.approx_photo_count
    from (
      select f.venue_id, f.location as cand_location, f.approx_photo_count
      from app_private.featured_venue_candidates f
      where st_dwithin(f.location, v_point, v_radius)
        and (cardinality(v_exclude_ids) = 0 or not (f.venue_id = any(v_exclude_ids)))
      order by f.location <-> v_point
      limit case when v_dietary_count = 0 then 160 else 280 end
    ) fvc
    join public.venues nv on nv.id = fvc.venue_id
    join public.buildings b on b.id = nv.building_id
    where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
      and not b.is_closed_today
      and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
      and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
    order by distance_meters asc, nv.id
    limit case when v_dietary_count = 0 then 120 else 240 end
  ),
  stage_a_urls as (
    select
      nv.venue_id,
      btrim(d.image_url) as raw_url
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    where v_dietary_count > 0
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
    where v_dietary_count > 0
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
    where v_dietary_count = 0
    union all
    select
      sau.venue_id,
      count(distinct sau.raw_url)::integer as approx_photo_count
    from stage_a_urls sau
    where v_dietary_count > 0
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
    limit least(greatest(v_stall_limit + 6, 18), 32)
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
$function$
;
revoke all on function public.get_featured_stalls_nearby_v1(double precision, double precision, integer, text[], integer, integer, text[]) from public;
grant execute on function public.get_featured_stalls_nearby_v1(double precision, double precision, integer, text[], integer, integer, text[]) to anon, authenticated, service_role;


-- Restore public.get_top_picks_nearby_v1
CREATE OR REPLACE FUNCTION public.get_top_picks_nearby_v1(p_lat double precision, p_lng double precision, p_radius_meters integer DEFAULT 1000, p_meal_slot text DEFAULT 'lunch'::text, p_dietary_flags text[] DEFAULT '{}'::text[], p_max_price numeric DEFAULT NULL::numeric, p_exclude_dish_ids text[] DEFAULT '{}'::text[], p_per_stall_limit integer DEFAULT 3, p_limit integer DEFAULT 36)
 RETURNS TABLE(dish_id text, dish_name text, venue_id text, venue_name text, venue_logo_url text, building_id text, building_name text, planning_area text, operating_hours text, is_open boolean, venue_latitude double precision, venue_longitude double precision, coordinate_source text, distance_meters integer, price numeric, price_range text, rating numeric, review_count integer, image_url text, food_type text, food_category text, course text, meal_slots text[], is_standalone_meal boolean, is_sharing_bundle boolean, meal_classification_source text, meal_classification_confidence numeric, availability_flags text[], dietary_flags text[], taste_vector jsonb, taste_confidence numeric, taste_source text, media_rights_status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions', 'pg_temp'
AS $function$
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
$function$
;
revoke all on function public.get_top_picks_nearby_v1(double precision, double precision, integer, text, text[], numeric, text[], integer, integer) from public;
grant execute on function public.get_top_picks_nearby_v1(double precision, double precision, integer, text, text[], numeric, text[], integer, integer) to anon, authenticated, service_role;


-- Restore public.get_discovery_feed_by_location
CREATE OR REPLACE FUNCTION public.get_discovery_feed_by_location(p_area_name text DEFAULT NULL::text, p_lat double precision DEFAULT NULL::double precision, p_lng double precision DEFAULT NULL::double precision, p_radius_meters integer DEFAULT 3000, p_limit integer DEFAULT 50, p_building_id text DEFAULT NULL::text)
 RETURNS TABLE(venue_id text, venue_name text, venue_logo_url text, building_id text, building_name text, planning_area text, is_open boolean, operating_hours text, distance_meters integer, top_dish_id text, top_dish_name text, top_dish_image text, top_dish_rating numeric, top_dish_review_count integer, top_dish_price numeric, top_dish_price_basis text, cuisine_tags text[], rank_score double precision)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
  v_area_key text := nullif(lower(trim(p_area_name)), '');
  v_area_lat double precision;
  v_area_lng double precision;
  v_point geography;
  v_radius double precision := greatest(coalesce(p_radius_meters, 3000), 1);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_candidate_limit integer := least(greatest(v_limit * 3, 30), 150);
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
      -- The stall's dishes in display order, checked for publication in that order and only until 8
      -- pass: the first is the top dish, and the score counts at most 8 dishes.
      select q.id, q.name, q.rating_avg, q.review_count, q.price, q.price_confidence,
        q.approved_image, q.primary_image,
        count(*) over () as eligible_dishes
      from (
        select o.*
        from (
          select
            d.id, d.name, d.rating_avg, d.review_count, d.price, d.price_confidence,
            d.venue_id, d.archived_at, d.merchant_draft, d.menu_approved_for_display,
            d.menu_rights_status, d.menu_source_url, d.canonical_dish_id, d.variant_id, d.image_sha256,
            di.approved_image,
            public.catalog_display_image_url(
              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
            ) as primary_image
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
          order by (di.approved_image is not null) desc,
            (public.catalog_display_image_url(
              d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
            ) is not null) desc,
            d.must_order desc, d.is_featured desc, d.rating_avg desc, d.review_count desc, d.id
          offset 0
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
$function$
;



-- Restore public.count_venues_in_area
CREATE OR REPLACE FUNCTION public.count_venues_in_area(p_lat double precision, p_lng double precision, p_radius_meters integer DEFAULT 3000)
 RETURNS integer
 LANGUAGE sql
 SET search_path TO 'public', 'extensions'
AS $function$
  select count(v.id)::integer
  from venues v
  join buildings b on b.id = v.building_id
  where
    p_lat is not null
    and p_lng is not null
    and (
      nullif(p_radius_meters, 0) is null
      or st_dwithin(
        b.location,
        st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography,
        p_radius_meters
      )
    );
$function$
;



-- Restore public.get_stall_refinements
CREATE OR REPLACE FUNCTION public.get_stall_refinements(p_venue_id text)
 RETURNS TABLE(neighbors jsonb, start_here jsonb, sold_out_until timestamp with time zone, cleaning_until timestamp with time zone)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  with target as materialized (
    select v.id, v.building_id, v.floor
    from public.venues v
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  candidates as materialized (
    select v.id, v.name, v.unit_number, v.floor
    from target t
    join public.venues v on v.building_id = t.building_id and v.id <> t.id
    where not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    )
  ),
  covered as (
    select c.*, count(d.id) as dish_count
    from candidates c
    join public.dishes d on d.venue_id = c.id
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
    group by c.id, c.name, c.unit_number, c.floor
    order by dish_count desc, c.name, c.id
    limit 4
  ),
  nearby as (
    select c.*, case when c.floor = t.floor then 0 else 1 end as floor_rank
    from candidates c
    cross join target t
    order by floor_rank, c.unit_number, c.name, c.id
    limit 6
  ),
  singapore_day as (
    select date_trunc('day', now() at time zone 'Asia/Singapore') as start_local
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'unit_number', n.unit_number)
                       order by n.floor_rank, n.unit_number, n.name, n.id)
      from nearby n
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'unit_number', c.unit_number)
                       order by c.dish_count desc, c.name, c.id)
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
$function$
;
revoke all on function public.get_stall_refinements(text) from public;
grant execute on function public.get_stall_refinements(text) to anon, authenticated, service_role;


-- Restore app_private.stall_menu_rows
CREATE OR REPLACE FUNCTION app_private.stall_menu_rows(p_venue_id text, p_after_score double precision, p_after_id text, p_limit integer, p_legacy boolean)
 RETURNS TABLE(dish_id text, rank_score double precision, item jsonb)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  with candidates as materialized (
    select
      d.id,
      d.archived_at,
      d.merchant_draft,
      d.food_type,
      d.course,
      d.cuisine_tags,
      -- The score must round-trip through JSON under the pooler's float settings.
      round((0.55::double precision
        + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
        + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
      )::numeric, 6)::double precision as score
    from public.dishes d
    join public.buildings b on b.id = d.building_id
    where d.venue_id = p_venue_id
      and (p_legacy or d.archived_at is null)
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
    order by d.rating_avg desc, d.review_count desc, d.id
    limit case when p_legacy then 750 end
  ),
  page as materialized (
    -- Legacy window: every candidate as before.
    select l.* from (
      select c.*
      from candidates c
      where c.archived_at is null
        and not c.merchant_draft
        and (p_after_score is null
          or c.score < p_after_score
          or (c.score = p_after_score and c.id > p_after_id))
      order by c.score desc, c.id
      limit least(greatest(p_limit, 1), 51)
    ) l
    where p_legacy is true
    union all
    -- Pages (round 10): the stall's dishes in page order (ids and page scores only), each then read
    -- as the viewer, in that order, only until the page is full. A dish the viewer may not see is
    -- skipped as before; the page is the same.
    select x.* from (
      select v.id, v.archived_at, v.merchant_draft, v.food_type, v.course, v.cuisine_tags, v.score
      from app_private.stall_menu_order_r10(p_venue_id, p_after_score, p_after_id) with ordinality as o(dish_id, score, ord)
      cross join lateral (
        select d.id, d.archived_at, d.merchant_draft, d.food_type, d.course, d.cuisine_tags,
          round((0.55::double precision
            + 0.25 * least(greatest(d.rating_avg::double precision / 5, 0), 1)
            + 0.20 * greatest(0, 1 - d.distance_meters::double precision / 2500)
          )::numeric, 6)::double precision as score
        from public.dishes d
        join public.buildings b on b.id = d.building_id
        -- By id only (the order step already kept this stall's dishes), so each dish is looked up on
        -- its own as the list is read, never the whole stall at once.
        where d.id = o.dish_id
          and d.archived_at is null
          and not d.merchant_draft
          and public.catalog_menu_is_displayable(
            d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
          )
      ) v
      order by o.ord
      limit least(greatest(p_limit, 1), 51)
    ) x
    where p_legacy is not true
  ),
  detail_guard as materialized (
    -- Is public.get_dish_detail still the version copied into the page query below (round 10)?
    select (select coalesce((select md5(concat_ws('|', f.prosrc, f.prolang::text, f.prosecdef::text, f.provolatile::text, f.proretset::text,
      coalesce(f.proconfig::text, ''), coalesce(f.proallargtypes::text, ''), coalesce(f.proargmodes::text, ''), coalesce(f.proargnames::text, '')))
      from pg_catalog.pg_proc f where f.oid = to_regprocedure('public.get_dish_detail(text)')), '') = '0410c91ca180873fcc6d124fd5a4df7c') as same
  )
  select
    p.id,
    p.score,
    to_jsonb(d) || jsonb_build_object(
      'id', d.dish_id,
      'rating_avg', d.rating,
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
  cross join lateral (
    -- public.get_dish_detail(p.id), read here (round 10) while it is the version copied below
    select g.dish_id::text as dish_id, g.venue_id::text as venue_id, g.building_id::text as building_id, g.venue_name::text as venue_name, g.unit_number::text as unit_number, g.floor::text as floor, g.name::text as name, g.image_url::text as image_url, g.blurhash::text as blurhash, g.distance_meters::integer as distance_meters, g.rating::numeric as rating, g.review_count::integer as review_count, g.price::numeric as price, g.price_range::text as price_range, g.live_crowd::text as live_crowd, g.taste_tags::text[] as taste_tags, g.taste_vector::jsonb as taste_vector, g.dietary_flags::text[] as dietary_flags, g.gallery::text[] as gallery, g.description::text as description, g.must_order::boolean as must_order, g.availability_flags::text[] as availability_flags, g.reviews::jsonb as reviews, g.taste_confidence::numeric as taste_confidence, g.updated_at::timestamp with time zone as updated_at, g.price_basis::text as price_basis, g.price_checked_at::timestamp with time zone as price_checked_at, g.halal_status::text as halal_status
    from (

  select
    d.id as dish_id,
    d.venue_id,
    d.building_id,
    v.name as venue_name,
    v.unit_number,
    v.floor,
    d.name,
    public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) as image_url,
    d.blurhash,
    d.distance_meters,
    d.rating_avg as rating,
    d.review_count,
    d.price,
    d.price_range,
    d.live_crowd,
    d.taste_tags,
    jsonb_build_object(
      'sweet', coalesce(dtv.sweet, 5),
      'spicy', coalesce(dtv.spicy, 5),
      'sour', coalesce(dtv.sour, 5),
      'salty', coalesce(dtv.salty, 5),
      'rich', coalesce(dtv.rich, 5),
      'aromatic', coalesce(dtv.aromatic, 5)
    ) as taste_vector,
    coalesce((
      select array_agg(df.slug::text order by df.slug::text)
      from dish_dietary_flags ddf
      join dietary_flags df on df.id = ddf.dietary_flag_id
      where ddf.dish_id = d.id
    ), '{}'::text[]) as dietary_flags,
    coalesce((
      select array_agg(safe_image.url order by safe_image.sort_order)
      from (
        select
          di.sort_order,
          public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
        from dish_images di
        where di.dish_id = d.id
      ) safe_image
      where safe_image.url is not null
    ), case
      when public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url) is null
        then '{}'::text[]
      else array[
        public.catalog_display_image_url(d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url)
      ]
    end) as gallery,
    d.description,
    d.must_order,
    d.availability_flags,
    -- Reviews load through listRecentReviews (paged, signed photos, owner replies).
    -- The column stays for older clients but is always empty: no unbounded list.
    '[]'::jsonb as reviews,
    -- Confidence only describes AI-tagged vectors; seed/curated vectors are fully trusted.
    case
      when dtv.confidence is null or dtv.source = 'default' then null
      else dtv.confidence
    end as taste_confidence,
    d.updated_at,
    case d.price_confidence
      when 'counter_price' then 'counter'
      when 'listed_price' then 'menu'
      when 'delivery_price' then 'delivery'
    end as price_basis,
    coalesce(d.price_checked_at, d.created_at) as price_checked_at,
    case
      when exists (
        select 1
        from dish_dietary_flags ddf
        join dietary_flags df on df.id = ddf.dietary_flag_id
        where ddf.dish_id = d.id
          and df.slug::text = 'halal'
      ) then 'yes'
      when d.dietary_status->'flags'->>'halal' in ('yes', 'no') then d.dietary_status->'flags'->>'halal'
      else 'unknown'
    end as halal_status
  from dishes d
  join venues v on v.id = d.venue_id
  left join dish_taste_vectors dtv on dtv.dish_id = d.id
  where d.id = p.id
    and d.archived_at is null
    and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
  limit 1
    ) g
    where (select dg.same from detail_guard dg)
    union all
    select g.* from public.get_dish_detail(p.id) g
    where not (select dg.same from detail_guard dg)
  ) d
  order by p.score desc, p.id;
$function$
;
revoke all on function app_private.stall_menu_rows(text, double precision, text, integer, boolean) from public;
grant execute on function app_private.stall_menu_rows(text, double precision, text, integer, boolean) to anon, authenticated, service_role;


-- Restore public.get_venue_detail
CREATE OR REPLACE FUNCTION public.get_venue_detail(p_venue_id text)
 RETURNS TABLE(venue_id text, building_id text, name text, unit_number text, floor text, is_open boolean, live_crowd text, top_dish_id text, operating_hours text, closure_notice text, logo_url text, building jsonb, delivery_links jsonb, dishes jsonb, display_image_url text, opening_schedule jsonb, latitude double precision, longitude double precision, merchant_profile jsonb, active_promotions jsonb, claim_status text)
 LANGUAGE sql
 SET search_path TO 'public', 'extensions'
AS $function$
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
      select jsonb_agg(to_jsonb(sd) order by sd.rank_score desc, sd.dish_id)
      from public.search_dishes(
        p_query => null,
        p_lat => null,
        p_lng => null,
        p_radius_meters => null,
        p_dietary_flags => '{}'::text[],
        p_limit => 50,
        p_cursor_score => null,
        p_cursor_id => null,
        p_venue_id => v.id,
        p_area_name => null,
        p_cuisine_tags => null,
        p_max_price => null,
        p_open_only => false
      ) sd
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
$function$
;



-- Restore app_private.featured_venue_candidates from live DB state
truncate table app_private.featured_venue_candidates;
select app_private.rebuild_featured_venue_candidates();
