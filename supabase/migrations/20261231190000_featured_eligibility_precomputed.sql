-- smoke: supabase/smoke/featured_eligibility_precomputed.sql
-- Rollback: supabase/rollbacks/20261231190000_featured_eligibility_precomputed.down.sql
-- Precompute conservative distinct photo digest counts, hero-eligible counts, and
-- average image quality scores on app_private.featured_venue_candidates and
-- app_private.featured_venue_dietary_candidates, with partial GiST indexes so
-- public.get_featured_stalls_nearby_v1 skips provably ineligible venues at index scan.

alter table app_private.featured_venue_candidates
  add column if not exists distinct_photo_count integer not null default 0,
  add column if not exists hero_eligible_count integer not null default 0,
  add column if not exists avg_image_quality_score numeric(5, 2),
  add column if not exists last_validated_at timestamptz not null default now();

alter table app_private.featured_venue_dietary_candidates
  add column if not exists distinct_photo_count integer not null default 0,
  add column if not exists hero_eligible_count integer not null default 0,
  add column if not exists avg_image_quality_score numeric(5, 2),
  add column if not exists last_validated_at timestamptz not null default now();

create index if not exists idx_featured_venue_candidates_eligible_gist
  on app_private.featured_venue_candidates using gist (location)
  where distinct_photo_count >= 5 and hero_eligible_count >= 1;

create index if not exists idx_featured_venue_dietary_eligible_gist
  on app_private.featured_venue_dietary_candidates using gist (location)
  where distinct_photo_count >= 5 and hero_eligible_count >= 1;

create index if not exists idx_featured_venue_dietary_slug_eligible
  on app_private.featured_venue_dietary_candidates (dietary_slug, venue_id)
  where distinct_photo_count >= 5 and hero_eligible_count >= 1;

create or replace function app_private.recompute_featured_eligibility_counts(
  p_venue_ids text[] default null
)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_filter boolean := p_venue_ids is not null and cardinality(p_venue_ids) > 0;
begin
  with target_venues as materialized (
    select
      v.id as venue_id,
      nullif(btrim(v.logo_url), '') as logo_url
    from public.venues v
    where (not v_filter or v.id = any(p_venue_ids))
  ),
  media_rows as materialized (
    select
      d.id as dish_id,
      tv.venue_id,
      coalesce(nullif(btrim(lower(d.perceptual_hash)), ''), btrim(d.image_url)) as digest_key,
      (d.hero_eligible = true) as is_hero,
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
      d.id as dish_id,
      tv.venue_id,
      coalesce(nullif(btrim(lower(di.perceptual_hash)), ''), btrim(di.url)) as digest_key,
      (di.hero_eligible = true) as is_hero,
      di.image_quality_score::numeric as quality_score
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
  venue_stats as (
    select
      mr.venue_id,
      count(distinct mr.digest_key)::integer as distinct_photo_count,
      count(*) filter (where mr.is_hero)::integer as hero_eligible_count,
      round(avg(mr.quality_score), 2) as avg_image_quality_score
    from media_rows mr
    group by mr.venue_id
  )
  update app_private.featured_venue_candidates fvc
  set
    distinct_photo_count = coalesce(vs.distinct_photo_count, 0),
    hero_eligible_count = coalesce(vs.hero_eligible_count, 0),
    avg_image_quality_score = vs.avg_image_quality_score,
    last_validated_at = now()
  from target_venues tv
  left join venue_stats vs on vs.venue_id = tv.venue_id
  where fvc.venue_id = tv.venue_id;

  with target_venues as materialized (
    select
      v.id as venue_id,
      nullif(btrim(v.logo_url), '') as logo_url
    from public.venues v
    where (not v_filter or v.id = any(p_venue_ids))
  ),
  dietary_media as materialized (
    select
      tv.venue_id,
      df.slug::text as dietary_slug,
      coalesce(nullif(btrim(lower(d.perceptual_hash)), ''), btrim(d.image_url)) as digest_key,
      (d.hero_eligible = true) as is_hero,
      d.image_quality_score::numeric as quality_score
    from target_venues tv
    join public.dishes d on d.venue_id = tv.venue_id
    join public.dish_dietary_flags ddf on ddf.dish_id = d.id
    join public.dietary_flags df on df.id = ddf.dietary_flag_id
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
      df.slug::text as dietary_slug,
      coalesce(nullif(btrim(lower(di.perceptual_hash)), ''), btrim(di.url)) as digest_key,
      (di.hero_eligible = true) as is_hero,
      di.image_quality_score::numeric as quality_score
    from target_venues tv
    join public.dishes d on d.venue_id = tv.venue_id
    join public.dish_images di on di.dish_id = d.id
    join public.dish_dietary_flags ddf on ddf.dish_id = d.id
    join public.dietary_flags df on df.id = ddf.dietary_flag_id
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
  dietary_stats as (
    select
      dm.venue_id,
      dm.dietary_slug,
      count(distinct dm.digest_key)::integer as distinct_photo_count,
      count(*) filter (where dm.is_hero)::integer as hero_eligible_count,
      round(avg(dm.quality_score), 2) as avg_image_quality_score
    from dietary_media dm
    group by dm.venue_id, dm.dietary_slug
  )
  update app_private.featured_venue_dietary_candidates fd
  set
    distinct_photo_count = coalesce(ds.distinct_photo_count, 0),
    hero_eligible_count = coalesce(ds.hero_eligible_count, 0),
    avg_image_quality_score = ds.avg_image_quality_score,
    last_validated_at = now()
  from target_venues tv
  left join dietary_stats ds on ds.venue_id = tv.venue_id
  where fd.venue_id = tv.venue_id
    and (ds.dietary_slug is null or fd.dietary_slug = ds.dietary_slug);
end;
$$;

revoke all on function app_private.recompute_featured_eligibility_counts(text[]) from public;

select app_private.recompute_featured_eligibility_counts(null);

do $migration$
declare
  rpc regprocedure := 'public.get_featured_stalls_nearby_v1(double precision,double precision,integer,text[],integer,integer,text[])'::regprocedure;
  definition text := pg_get_functiondef(rpc);
  patched text;
begin
  if position('fc.distinct_photo_count >= 5' in definition) = 0 then
    patched := replace(
      definition,
      'where v_dietary_count = 0
          and st_dwithin(fc.location, v_point, v_radius)',
      'where v_dietary_count = 0
          and fc.distinct_photo_count >= 5
          and fc.hero_eligible_count >= 1
          and st_dwithin(fc.location, v_point, v_radius)'
    );
    patched := replace(
      patched,
      'where v_dietary_count = 1
          and fd.dietary_slug = v_dietary[1]
          and st_dwithin(fd.location, v_point, v_radius)',
      'where v_dietary_count = 1
          and fd.dietary_slug = v_dietary[1]
          and fd.distinct_photo_count >= 5
          and fd.hero_eligible_count >= 1
          and st_dwithin(fd.location, v_point, v_radius)'
    );
    patched := replace(
      patched,
      'where v_dietary_count >= 2
          and fd.dietary_slug = any(v_dietary)
          and st_dwithin(fd.location, v_point, v_radius)',
      'where v_dietary_count >= 2
          and fd.dietary_slug = any(v_dietary)
          and fd.distinct_photo_count >= 5
          and fd.hero_eligible_count >= 1
          and fc.distinct_photo_count >= 5
          and fc.hero_eligible_count >= 1
          and st_dwithin(fd.location, v_point, v_radius)'
    );
    if patched = definition then
      raise exception 'Could not patch seed_venues predicates in get_featured_stalls_nearby_v1';
    end if;
    execute patched;
  end if;
end;
$migration$;
