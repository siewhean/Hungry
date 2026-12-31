-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/featured_stalls_nearby_v1.sql
-- Phase 5: Dedicated Featured Stalls nearby RPC (independent of Top 3's 1 km limit; searches
-- up to 5 km via inline GiST KNN). Strictly excludes ai_illustrative/unverified/placeholder/
-- rejected media, deduplicates by perceptual_hash / image_sha256 / URL, enforces dietary superset,
-- and returns ONLY stalls with >= 5 distinct genuine verified photos.
-- Rollback: supabase/rollbacks/20261224161000_featured_stalls_nearby_v1.down.sql

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/get_featured_stalls_nearby_v1',
  60,
  120,
  'Phase 5 dedicated Featured Stalls nearby RPC (genuine verified non-AI media only)'
)
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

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
  genuine_dishes as (
    select
      nv.*,
      d.id as dish_id,
      d.name as dish_name,
      d.price,
      d.price_range,
      d.rating_avg as rating,
      d.review_count,
      d.must_order,
      best_img.display_url as image_url,
      best_img.rights_status as media_rights_status,
      coalesce(best_img.quality_score, d.image_quality_score) as image_quality_score,
      coalesce(best_img.hero_ok, d.hero_eligible) as hero_eligible,
      coalesce(best_img.phash, d.perceptual_hash) as perceptual_hash,
      d.image_sha256,
      d.food_type,
      coalesce(
        nullif(trim(coalesce(best_img.phash, d.perceptual_hash)), ''),
        nullif(trim(d.image_sha256), ''),
        best_img.display_url
      ) as dedupe_key
    from nearby_venues nv
    join public.dishes d on d.venue_id = nv.venue_id
    cross join lateral (
      select
        cand.display_url,
        cand.rights_status,
        cand.quality_score,
        cand.hero_ok,
        cand.phash
      from (
        select
          public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          ) as display_url,
          di.media_rights_status as rights_status,
          di.image_quality_score as quality_score,
          di.hero_eligible as hero_ok,
          di.perceptual_hash as phash,
          1 as src_rank,
          di.sort_order
        from public.dish_images di
        where di.dish_id = d.id
          and di.media_approved_for_display = true
          and di.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and public.catalog_display_image_url(
            di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
          ) is not null
        union all
        select
          public.catalog_display_image_url(
            d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
          ) as display_url,
          d.media_rights_status as rights_status,
          d.image_quality_score as quality_score,
          d.hero_eligible as hero_ok,
          d.perceptual_hash as phash,
          2 as src_rank,
          0 as sort_order
        where d.media_approved_for_display = true
          and d.media_rights_status in ('brand_official', 'operator_owned', 'merchant_owned', 'user_submitted', 'permitted_api', 'licensed')
          and public.catalog_display_image_url(
            d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
          ) is not null
      ) cand
      order by
        coalesce(cand.hero_ok, true) desc,
        coalesce(cand.quality_score, 50) desc,
        cand.src_rank asc,
        cand.sort_order asc
      limit 1
    ) best_img
    where d.archived_at is null
      and not d.merchant_draft
      and (nv.venue_logo_url is null or best_img.display_url <> nv.venue_logo_url)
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
