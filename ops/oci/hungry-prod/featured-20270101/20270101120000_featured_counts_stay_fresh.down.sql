-- Rollback for 20270101120000_featured_counts_stay_fresh.sql
-- Puts back the candidate code of 20261226030000, 20261226040000 and 20261231190000, then counts once as before.
-- down-loses-data: the deletes sit inside functions that rebuild derived candidate rows; no source row is touched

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

revoke all on function app_private.refresh_featured_venue_candidates(text[]) from public;
revoke all on function app_private.rebuild_featured_venue_candidates() from public;
revoke all on function app_private.recompute_featured_eligibility_counts(text[]) from public;

select app_private.recompute_featured_eligibility_counts(null);
