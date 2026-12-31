-- smoke: supabase/smoke/featured_candidate_continuation.sql
-- HOME-FIX6: continue past empty candidate batches under the existing 7-arg RPC.
-- Only limit output photos after publication, best-per-dish and digest checks.
-- Local regression: supabase/tests/featured_candidate_continuation.sql
-- Rollback: supabase/rollbacks/20261231171500_featured_candidate_continuation.down.sql
-- Replace only the known RPC body. Keep the installed signature, permissions,
-- attributes and canonical field projection. Reject unexpected catalogue drift.
-- Fingerprints are SHA-256 of pg_proc.prosrc (exact UTF-8, including newlines).
do $migration$
declare
  rpc regprocedure := 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
  previous_body text;
  previous_hash text;
  target_body text := $body$
declare
  v_point geography;
  v_radius double precision := least(greatest(coalesce(p_radius_meters, 3000), 500), 25000);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 12), 1), 24);
  v_dishes_per_stall integer := least(greatest(coalesce(p_dishes_per_stall, 12), 5), 20);
  v_dietary text[] := coalesce(array(select distinct btrim(x) from unnest(coalesce(p_dietary_flags, '{}'::text[])) x where nullif(btrim(x), '') is not null), '{}'::text[]);
  v_exclude_ids text[] := coalesce(p_exclude_venue_ids, '{}'::text[]);
  v_dietary_ids uuid[] := '{}'::uuid[];
  v_dietary_count integer := 0;
  v_window record;
  v_offset integer;
  v_ordered_ids text[];
  v_batch_size integer := least(greatest(v_stall_limit + 4, 14), 28);
  v_seed_size integer;
  v_has_dish_images boolean := false;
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

  select exists (
    select 1
    from public.dish_images di
    where di.media_approved_for_display = true
      and di.hero_eligible is distinct from false
      and di.media_rights_status in (
        'brand_official', 'operator_owned', 'merchant_owned',
        'user_submitted', 'permitted_api', 'licensed'
      )
    limit 1
  ) into v_has_dish_images;

  v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;

  -- Seed windows bound the expensive venue and media checks. Order ties by
  -- outlet ID so the same exclusion list always picks the same next window.
  v_seed_size := case when v_dietary_count <= 1 then 160 else 200 end;
  for v_window in
    with seed_venues as (
      select f.venue_id, f.location as cand_location, f.approx_photo_count
      from (
        select fc.venue_id, fc.location, fc.approx_photo_count
        from app_private.featured_venue_candidates fc
        where v_dietary_count = 0
          and st_dwithin(fc.location, v_point, v_radius)
          and (cardinality(v_exclude_ids) = 0 or not (fc.venue_id = any(v_exclude_ids)))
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
      ) fm
    ),
    numbered as (
      select s.venue_id, s.approx_photo_count,
        (row_number() over (order by s.cand_location <-> v_point, s.venue_id) - 1)
          / v_seed_size as window_no
      from seed_venues s
    )
    select array_agg(n.venue_id order by n.venue_id) as ids,
           array_agg(n.approx_photo_count order by n.venue_id) as counts
    from numbered n
    group by n.window_no
    order by n.window_no
  loop
    -- Evaluate multi-flag intersections once per window, even if every
    -- candidate is rejected by the final display and digest checks.
    with seed_venues as (
      select x.venue_id, x.approx_photo_count
      from unnest(v_window.ids, v_window.counts) x(venue_id, approx_photo_count)
    ),
    nearby_venues as materialized (
      select
        nv.id as venue_id,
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
        nv.google_rating,
        nv.google_review_count,
        st_distance(coalesce(nv.location, b.location), v_point)::integer as distance_meters,
        sv.approx_photo_count
      from seed_venues sv
      join public.venues nv on nv.id = sv.venue_id
      join public.buildings b on b.id = nv.building_id
      where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
        and not b.is_closed_today
        and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
        and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
        and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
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
        and v_has_dish_images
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
    )
    select array_agg(nv.venue_id order by
      qvc.approx_photo_count desc,
      (nv.venue_cover_url is not null) desc,
      coalesce(nv.google_rating, 0) desc,
      coalesce(nv.google_review_count, 0) desc,
      nv.distance_meters asc,
      nv.venue_id
    ) into v_ordered_ids
    from nearby_venues nv
    join qualified_venue_counts qvc on qvc.venue_id = nv.venue_id;

    v_offset := 0;
    while v_offset < cardinality(v_ordered_ids) loop
      -- A rejected batch does not end the radius. Return the first nonempty
      -- batch, even if short. The caller excludes emitted IDs on the next call.
      return query
      with candidate_venues as materialized (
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
        from public.venues nv
        join public.buildings b on b.id = nv.building_id
        where coalesce(nv.operating_status, 'open_permanently') = 'open_permanently'
          and not b.is_closed_today
          and st_distance(coalesce(nv.location, b.location), v_point) <= v_radius
          and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = nv.id)
          and not public.catalog_entity_has_whole_hold_r32('venue', nv.id)
          and nv.id = any(v_ordered_ids[v_offset + 1 : v_offset + v_batch_size])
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
            sub.dish_id,
            sub.dish_name,
            sub.price,
            sub.price_range,
            sub.rating,
            sub.review_count,
            sub.must_order,
            img.display_url,
            sub.rights_status,
            sub.quality_score,
            sub.hero_ok,
            sub.phash,
            sub.image_sha256,
            sub.food_type
          from (
            select
              d.id as dish_id,
              d.venue_id,
              d.archived_at,
              d.merchant_draft,
              d.menu_approved_for_display,
              d.menu_rights_status,
              d.menu_source_url,
              d.canonical_dish_id,
              d.variant_id,
              d.name as dish_name,
              d.price,
              d.price_range,
              d.rating_avg as rating,
              d.review_count,
              d.must_order,
              d.image_url,
              d.media_approved_for_display,
              d.media_rights_status as rights_status,
              d.media_source_url,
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
            order by
              (d.hero_eligible is true) desc,
              (d.hero_eligible is null) desc,
              d.image_quality_score desc nulls last,
              d.must_order desc,
              d.rating_avg desc,
              d.review_count desc,
              d.id
            offset 0
          ) sub
          cross join lateral (
            select public.catalog_display_image_url(
              sub.image_url, sub.media_approved_for_display, sub.rights_status, sub.media_source_url
            ) as display_url
          ) img
          where img.display_url is not null
            and public.dish_is_consumer_publishable_r32(
              sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
              sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
              sub.canonical_dish_id, sub.variant_id, sub.image_sha256
            )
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
            sub.dish_id,
            sub.dish_name,
            sub.price,
            sub.price_range,
            sub.rating,
            sub.review_count,
            sub.must_order,
            img.display_url,
            sub.rights_status,
            sub.quality_score,
            sub.hero_ok,
            sub.phash,
            sub.image_sha256,
            sub.food_type,
            sub.sort_order
          from (
            select
              d.id as dish_id,
              d.venue_id,
              d.archived_at,
              d.merchant_draft,
              d.menu_approved_for_display,
              d.menu_rights_status,
              d.menu_source_url,
              d.canonical_dish_id,
              d.variant_id,
              d.name as dish_name,
              d.price,
              d.price_range,
              d.rating_avg as rating,
              d.review_count,
              d.must_order,
              di.url as image_url,
              di.media_approved_for_display,
              di.media_rights_status as rights_status,
              di.media_source_url,
              coalesce(di.image_quality_score, case when btrim(di.url) = btrim(d.image_url) then d.image_quality_score end) as quality_score,
              coalesce(di.hero_eligible, case when btrim(di.url) = btrim(d.image_url) then d.hero_eligible end) as hero_ok,
              coalesce(di.perceptual_hash, case when btrim(di.url) = btrim(d.image_url) then d.perceptual_hash end) as phash,
              case when btrim(di.url) = btrim(d.image_url) then d.image_sha256 end as image_sha256,
              d.food_type,
              di.sort_order
            from public.dishes d
            join public.dish_images di on di.dish_id = d.id
            where v_has_dish_images
              and d.venue_id = cv.venue_id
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
            order by
              (di.hero_eligible is true) desc,
              (di.hero_eligible is null) desc,
              di.image_quality_score desc nulls last,
              di.sort_order asc,
              d.rating_avg desc,
              d.id
            offset 0
          ) sub
          cross join lateral (
            select public.catalog_display_image_url(
              sub.image_url, sub.media_approved_for_display, sub.rights_status, sub.media_source_url
            ) as display_url
          ) img
          where img.display_url is not null
            and public.dish_is_consumer_publishable_r32(
              sub.dish_id, sub.venue_id, sub.archived_at, sub.merchant_draft,
              sub.menu_approved_for_display, sub.menu_rights_status, sub.menu_source_url,
              sub.canonical_dish_id, sub.variant_id, sub.image_sha256
            )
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
              sbp.sort_order asc, sbp.display_url asc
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
        order by stall_rn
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
      if found then
        return;
      end if;
      v_offset := v_offset + v_batch_size;
    end loop;
  end loop;
end;
$body$;
  canonical boolean;
begin
  select p.prosrc into strict previous_body from pg_proc p where p.oid = rpc;
  previous_hash := encode(sha256(convert_to(previous_body, 'UTF8')), 'hex');
  case previous_hash
    when '9055f63a8b27732dfc6fa782c1fb49867978bed0523289d4d0cf251ac698c28a' then canonical := false;
    when '8d5617af2f5e30db96b8db5ea37ed7822949e4fc764407ecda29a11d0c0a145b' then canonical := true;
    else raise exception 'Unexpected Featured RPC body (SHA-256 %). Review before replacing.', previous_hash;
  end case;

  if canonical then
    if to_regprocedure('app_private.resolve_canonical_dish_fields_r4(text,text,text,text,numeric)') is null then
      raise exception 'Installed Featured RPC requires canonical dish resolver r4';
    end if;
    target_body := replace(target_body, $old$bpd.dish_name,
          bpd.price,$old$, $new$c.name as dish_name,
          c.price,$new$);
    target_body := replace(target_body, $old$from best_per_dish bpd$old$, $new$from best_per_dish bpd
        cross join lateral app_private.resolve_canonical_dish_fields_r4(bpd.dish_id, bpd.venue_id, bpd.dish_name, null::text, bpd.price) c$new$);
  end if;

  if encode(sha256(convert_to(target_body, 'UTF8')), 'hex') <>
      (case when canonical then '84eb1bdd7ca7d0f66f49c0540da07a11b355e719c9661c484677354b893f3468'
            else '53b1ef6ed606dc93c74be3ed8a1190af064a136077c7f07f111d460fa94a0332' end) then
    raise exception 'Unexpected Featured target body. Review both migration directions.';
  end if;
  execute replace(pg_get_functiondef(rpc), previous_body, target_body);
  if (select p.prosrc from pg_proc p where p.oid = rpc) is distinct from target_body then
    raise exception 'Featured body replacement failed';
  end if;
end;
$migration$;
