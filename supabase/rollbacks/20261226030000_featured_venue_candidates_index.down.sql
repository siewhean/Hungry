-- down-loses-data: app_private.featured_venue_candidates is a derived spatial cache rebuilt from public.dishes, public.dish_images, and public.venues; dropping it loses zero authoritative data.
-- Rollback for 20261226030000_featured_venue_candidates_index.sql

drop trigger if exists trg_fvc_dishes_ins on public.dishes;
drop trigger if exists trg_fvc_dishes_upd on public.dishes;
drop trigger if exists trg_fvc_dishes_del on public.dishes;
drop trigger if exists trg_fvc_dish_images_ins on public.dish_images;
drop trigger if exists trg_fvc_dish_images_upd on public.dish_images;
drop trigger if exists trg_fvc_dish_images_del on public.dish_images;
drop trigger if exists trg_fvc_venues_upd on public.venues;
drop trigger if exists trg_fvc_buildings_upd on public.buildings;

drop function if exists app_private.trg_fvc_dishes_ins();
drop function if exists app_private.trg_fvc_dishes_upd();
drop function if exists app_private.trg_fvc_dishes_del();
drop function if exists app_private.trg_fvc_dish_images_ins();
drop function if exists app_private.trg_fvc_dish_images_upd();
drop function if exists app_private.trg_fvc_dish_images_del();
drop function if exists app_private.trg_fvc_venues_upd();
drop function if exists app_private.trg_fvc_buildings_upd();
drop function if exists app_private.rebuild_featured_venue_candidates();
drop function if exists app_private.refresh_featured_venue_candidates(text[]);

drop table if exists app_private.featured_venue_candidates;

-- Restore exact 20261226020000_featured_stalls_paginated_v2 definition of get_featured_stalls_nearby_v1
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
      nv.is_open
    from (
      select k.*
      from public.venues k
      where k.location is not null
        and (cardinality(v_exclude_ids) = 0 or not (k.id = any(v_exclude_ids)))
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
  double precision, double precision, integer, text[], integer, integer, text[]
) from public;
grant execute on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer, text[]
) to anon, authenticated, service_role;

comment on function public.get_featured_stalls_nearby_v1(
  double precision, double precision, integer, text[], integer, integer, text[]
) is 'Paginated Featured Stalls nearby RPC supporting p_exclude_venue_ids and expanding radius up to 25,000 m.';
