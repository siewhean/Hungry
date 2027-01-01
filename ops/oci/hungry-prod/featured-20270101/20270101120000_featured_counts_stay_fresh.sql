-- smoke: supabase/smoke/featured_counts_stay_fresh.sql
-- 20261231190000 counted each Featured candidate's photos once. Nothing counted them again, so a stall
-- added later stayed at 0 and could never show in Featured, and a stall kept an old count after its
-- photos or dietary labels changed.
-- This makes the functions that already keep the candidate lists (row changes and full rebuild) write the
-- counts in the same pass, and counts a photo the way get_featured_stalls_nearby_v1 does:
--   * same photo = same perceptual hash, else same file hash, else same address;
--   * a gallery copy of the dish's main photo takes the main photo's hero flag when it has none.
-- hero_eligible_count still needs one photo approved as a hero (true, not empty): the app shows no stall
-- without one (getFeaturedHeroUrl), so an empty flag on every photo hides nothing that would have shown.
-- Rollback: supabase/rollbacks/20270101120000_featured_counts_stay_fresh.down.sql

do $guard$
declare
  drifted text;
begin
  select string_agg(x.fn, ', ') into drifted
  from (values
      ('app_private.refresh_featured_venue_candidates(text[])', '53229333cc13294f6091029bca35731f617f3f3f78fdee094f58723750f5c08d'),
      ('app_private.rebuild_featured_venue_candidates()', '9ed3844949bb2afbe6b0132f37560af8767980879efbd3308ddf223fb5bf7c1d'),
      ('app_private.trg_fvc_dishes_upd()', '075fd606ffd9ec17a912f908326763c84ba9342759736b4bdd6d6906243d101d'),
      ('app_private.trg_fvc_dish_images_upd()', 'ae5b795d1a08fcadeede14ce522e97e2eeee7b265b369988e5bdd855d01dd4bf'),
      ('app_private.recompute_featured_eligibility_counts(text[])', '38b31b5c5aa6ff553911feca995bbc28efcba2b292c41d43eb7babb394a0de30')
    ) x(fn, body_sha256)
  where (
    select encode(sha256(convert_to(p.prosrc, 'UTF8')), 'hex')
    from pg_proc p where p.oid = to_regprocedure(x.fn)
  ) is distinct from x.body_sha256;
  if drifted is not null then
    raise exception 'Unexpected Featured candidate code: %. Review before replacing.', drifted;
  end if;
end;
$guard$;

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
      btrim(d.image_url) as raw_url,
      coalesce(
        nullif(btrim(d.perceptual_hash), ''), nullif(btrim(d.image_sha256), ''), btrim(d.image_url)
      ) as digest_key,
      d.hero_eligible as hero_ok,
      d.image_quality_score::numeric as quality_score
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
      btrim(di.url) as raw_url,
      coalesce(
        nullif(btrim(coalesce(
          di.perceptual_hash, case when btrim(di.url) = btrim(d.image_url) then d.perceptual_hash end
        )), ''),
        case when btrim(di.url) = btrim(d.image_url) then nullif(btrim(d.image_sha256), '') end,
        btrim(di.url)
      ) as digest_key,
      coalesce(
        di.hero_eligible, case when btrim(di.url) = btrim(d.image_url) then d.hero_eligible end
      ) as hero_ok,
      coalesce(
        di.image_quality_score, case when btrim(di.url) = btrim(d.image_url) then d.image_quality_score end
      )::numeric as quality_score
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
      count(distinct eu.raw_url)::integer as approx_photo_count,
      (count(distinct eu.digest_key) filter (where eu.hero_ok is distinct from false))::integer
        as distinct_photo_count,
      (count(*) filter (where eu.hero_ok is true))::integer as hero_eligible_count,
      round(avg(eu.quality_score), 2) as avg_image_quality_score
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
    insert into app_private.featured_venue_candidates (
      venue_id, location, approx_photo_count, distinct_photo_count, hero_eligible_count,
      avg_image_quality_score, last_validated_at, updated_at
    )
    select q.venue_id, q.cand_location, q.approx_photo_count, q.distinct_photo_count,
      q.hero_eligible_count, q.avg_image_quality_score, now(), now()
    from qualified q
    on conflict (venue_id) do update
      set location = excluded.location,
          approx_photo_count = excluded.approx_photo_count,
          distinct_photo_count = excluded.distinct_photo_count,
          hero_eligible_count = excluded.hero_eligible_count,
          avg_image_quality_score = excluded.avg_image_quality_score,
          last_validated_at = excluded.last_validated_at,
          updated_at = excluded.updated_at
    where app_private.featured_venue_candidates.location is distinct from excluded.location
       or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count
       or app_private.featured_venue_candidates.distinct_photo_count is distinct from excluded.distinct_photo_count
       or app_private.featured_venue_candidates.hero_eligible_count is distinct from excluded.hero_eligible_count
       or app_private.featured_venue_candidates.avg_image_quality_score is distinct from excluded.avg_image_quality_score
  ),
  qualified_dietary as materialized (
    select
      df.slug::text as dietary_slug,
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count,
      (count(distinct eu.digest_key) filter (where eu.hero_ok is distinct from false))::integer
        as distinct_photo_count,
      (count(*) filter (where eu.hero_ok is true))::integer as hero_eligible_count,
      round(avg(eu.quality_score), 2) as avg_image_quality_score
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
  insert into app_private.featured_venue_dietary_candidates (
      dietary_slug, venue_id, location, approx_photo_count, distinct_photo_count, hero_eligible_count,
      avg_image_quality_score, last_validated_at, updated_at
    )
  select qd.dietary_slug, qd.venue_id, qd.cand_location, qd.approx_photo_count, qd.distinct_photo_count,
      qd.hero_eligible_count, qd.avg_image_quality_score, now(), now()
  from qualified_dietary qd
  on conflict (dietary_slug, venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
          distinct_photo_count = excluded.distinct_photo_count,
          hero_eligible_count = excluded.hero_eligible_count,
          avg_image_quality_score = excluded.avg_image_quality_score,
          last_validated_at = excluded.last_validated_at,
        updated_at = excluded.updated_at
  where app_private.featured_venue_dietary_candidates.location is distinct from excluded.location
     or app_private.featured_venue_dietary_candidates.approx_photo_count is distinct from excluded.approx_photo_count
       or app_private.featured_venue_dietary_candidates.distinct_photo_count is distinct from excluded.distinct_photo_count
       or app_private.featured_venue_dietary_candidates.hero_eligible_count is distinct from excluded.hero_eligible_count
       or app_private.featured_venue_dietary_candidates.avg_image_quality_score is distinct from excluded.avg_image_quality_score;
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
      btrim(d.image_url) as raw_url,
      coalesce(
        nullif(btrim(d.perceptual_hash), ''), nullif(btrim(d.image_sha256), ''), btrim(d.image_url)
      ) as digest_key,
      d.hero_eligible as hero_ok,
      d.image_quality_score::numeric as quality_score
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
      btrim(di.url) as raw_url,
      coalesce(
        nullif(btrim(coalesce(
          di.perceptual_hash, case when btrim(di.url) = btrim(d.image_url) then d.perceptual_hash end
        )), ''),
        case when btrim(di.url) = btrim(d.image_url) then nullif(btrim(d.image_sha256), '') end,
        btrim(di.url)
      ) as digest_key,
      coalesce(
        di.hero_eligible, case when btrim(di.url) = btrim(d.image_url) then d.hero_eligible end
      ) as hero_ok,
      coalesce(
        di.image_quality_score, case when btrim(di.url) = btrim(d.image_url) then d.image_quality_score end
      )::numeric as quality_score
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
      count(distinct eu.raw_url)::integer as approx_photo_count,
      (count(distinct eu.digest_key) filter (where eu.hero_ok is distinct from false))::integer
        as distinct_photo_count,
      (count(*) filter (where eu.hero_ok is true))::integer as hero_eligible_count,
      round(avg(eu.quality_score), 2) as avg_image_quality_score
    from eligible_dish_urls eu
    group by eu.venue_id, eu.cand_location
    having count(distinct eu.raw_url) >= 5
  ),
  deleted_all as (
    delete from app_private.featured_venue_candidates fvc
    where not exists (select 1 from qualified q where q.venue_id = fvc.venue_id)
  ),
  upserted_all as (
    insert into app_private.featured_venue_candidates (
      venue_id, location, approx_photo_count, distinct_photo_count, hero_eligible_count,
      avg_image_quality_score, last_validated_at, updated_at
    )
    select q.venue_id, q.cand_location, q.approx_photo_count, q.distinct_photo_count,
      q.hero_eligible_count, q.avg_image_quality_score, now(), now()
    from qualified q
    on conflict (venue_id) do update
      set location = excluded.location,
          approx_photo_count = excluded.approx_photo_count,
          distinct_photo_count = excluded.distinct_photo_count,
          hero_eligible_count = excluded.hero_eligible_count,
          avg_image_quality_score = excluded.avg_image_quality_score,
          last_validated_at = excluded.last_validated_at,
          updated_at = excluded.updated_at
    where app_private.featured_venue_candidates.location is distinct from excluded.location
       or app_private.featured_venue_candidates.approx_photo_count is distinct from excluded.approx_photo_count
       or app_private.featured_venue_candidates.distinct_photo_count is distinct from excluded.distinct_photo_count
       or app_private.featured_venue_candidates.hero_eligible_count is distinct from excluded.hero_eligible_count
       or app_private.featured_venue_candidates.avg_image_quality_score is distinct from excluded.avg_image_quality_score
  ),
  qualified_dietary as materialized (
    select
      df.slug::text as dietary_slug,
      eu.venue_id,
      eu.cand_location,
      count(distinct eu.raw_url)::integer as approx_photo_count,
      (count(distinct eu.digest_key) filter (where eu.hero_ok is distinct from false))::integer
        as distinct_photo_count,
      (count(*) filter (where eu.hero_ok is true))::integer as hero_eligible_count,
      round(avg(eu.quality_score), 2) as avg_image_quality_score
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
  insert into app_private.featured_venue_dietary_candidates (
      dietary_slug, venue_id, location, approx_photo_count, distinct_photo_count, hero_eligible_count,
      avg_image_quality_score, last_validated_at, updated_at
    )
  select qd.dietary_slug, qd.venue_id, qd.cand_location, qd.approx_photo_count, qd.distinct_photo_count,
      qd.hero_eligible_count, qd.avg_image_quality_score, now(), now()
  from qualified_dietary qd
  on conflict (dietary_slug, venue_id) do update
    set location = excluded.location,
        approx_photo_count = excluded.approx_photo_count,
          distinct_photo_count = excluded.distinct_photo_count,
          hero_eligible_count = excluded.hero_eligible_count,
          avg_image_quality_score = excluded.avg_image_quality_score,
          last_validated_at = excluded.last_validated_at,
        updated_at = excluded.updated_at
  where app_private.featured_venue_dietary_candidates.location is distinct from excluded.location
     or app_private.featured_venue_dietary_candidates.approx_photo_count is distinct from excluded.approx_photo_count
       or app_private.featured_venue_dietary_candidates.distinct_photo_count is distinct from excluded.distinct_photo_count
       or app_private.featured_venue_dietary_candidates.hero_eligible_count is distinct from excluded.hero_eligible_count
       or app_private.featured_venue_dietary_candidates.avg_image_quality_score is distinct from excluded.avg_image_quality_score;

  select count(*)::integer into v_count from app_private.featured_venue_candidates;
  return v_count;
end;
$$;

create or replace function app_private.trg_fvc_dishes_upd()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_ids text[];
begin
  select coalesce(array_agg(distinct changed.venue_id), '{}'::text[])
  into v_ids
  from (
    select n.venue_id
    from new_rows n
    join old_rows o on o.id = n.id
    where o.venue_id is distinct from n.venue_id
       or o.archived_at is distinct from n.archived_at
       or o.merchant_draft is distinct from n.merchant_draft
       or o.media_approved_for_display is distinct from n.media_approved_for_display
       or o.media_rights_status is distinct from n.media_rights_status
       or o.hero_eligible is distinct from n.hero_eligible
       or o.image_url is distinct from n.image_url
       or o.perceptual_hash is distinct from n.perceptual_hash
       or o.image_sha256 is distinct from n.image_sha256
    union
    select o.venue_id
    from old_rows o
    join new_rows n on n.id = o.id
    where o.venue_id is distinct from n.venue_id
  ) changed;

  perform app_private.refresh_featured_venue_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_fvc_dish_images_upd()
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
  from (
    select n.dish_id
    from new_rows n
    join old_rows o on o.id = n.id
    where o.dish_id is distinct from n.dish_id
       or o.url is distinct from n.url
       or o.media_approved_for_display is distinct from n.media_approved_for_display
       or o.media_rights_status is distinct from n.media_rights_status
       or o.hero_eligible is distinct from n.hero_eligible
       or o.perceptual_hash is distinct from n.perceptual_hash
    union
    select o.dish_id
    from old_rows o
    join new_rows n on n.id = o.id
    where o.dish_id is distinct from n.dish_id
  ) changed
  join public.dishes d on d.id = changed.dish_id;

  perform app_private.refresh_featured_venue_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.recompute_featured_eligibility_counts(
  p_venue_ids text[] default null
)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  -- One place works out the counts: the same functions that keep the candidate lists.
  if p_venue_ids is null or cardinality(p_venue_ids) = 0 then
    perform app_private.rebuild_featured_venue_candidates();
  else
    perform app_private.refresh_featured_venue_candidates(p_venue_ids);
  end if;
end;
$$;

revoke all on function app_private.refresh_featured_venue_candidates(text[]) from public;
revoke all on function app_private.rebuild_featured_venue_candidates() from public;
revoke all on function app_private.recompute_featured_eligibility_counts(text[]) from public;

select app_private.rebuild_featured_venue_candidates();
