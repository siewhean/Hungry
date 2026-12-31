-- smoke: supabase/smoke/top_picks_venue_dietary_index.sql
-- Phase 4 (/goal speed pass): Sub-100ms dietary get_top_picks_nearby_v1 in dense zones (Orchard).
--   Adds compact app_private.venue_dietary_candidates (~33k rows, ~4 MB) + incremental triggers
--   so dietary Top Picks skips the 1,430+ non-matching venues around Orchard in <1 ms.
-- Rollback: supabase/rollbacks/20261226070000_top_picks_venue_dietary_index.down.sql

create table if not exists app_private.venue_dietary_candidates (
  dietary_flag_id uuid not null,
  venue_id text not null references public.venues(id) on delete cascade,
  primary key (dietary_flag_id, venue_id)
);

create index if not exists idx_vdc_venue_flag
  on app_private.venue_dietary_candidates (venue_id, dietary_flag_id);

create or replace function app_private.refresh_venue_dietary_candidates(p_venue_ids text[])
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

  with target as materialized (
    select distinct ddf.dietary_flag_id, d.venue_id
    from public.dishes d
    join public.dish_dietary_flags ddf on ddf.dish_id = d.id
    where d.venue_id = any(v_ids)
      and d.archived_at is null
      and not d.merchant_draft
      and d.price > 0
  ),
  del as (
    delete from app_private.venue_dietary_candidates vdc
    where vdc.venue_id = any(v_ids)
      and not exists (
        select 1 from target t
        where t.dietary_flag_id = vdc.dietary_flag_id and t.venue_id = vdc.venue_id
      )
  )
  insert into app_private.venue_dietary_candidates (dietary_flag_id, venue_id)
  select t.dietary_flag_id, t.venue_id from target t
  on conflict (dietary_flag_id, venue_id) do nothing;
end;
$$;

revoke all on function app_private.refresh_venue_dietary_candidates(text[]) from public;

create or replace function app_private.trg_vdc_ddf_ins()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_ids text[];
begin
  select array_agg(distinct d.venue_id) into v_ids
  from new_rows n join public.dishes d on d.id = n.dish_id;
  perform app_private.refresh_venue_dietary_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_vdc_ddf_del()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_ids text[];
begin
  select array_agg(distinct d.venue_id) into v_ids
  from old_rows o join public.dishes d on d.id = o.dish_id;
  perform app_private.refresh_venue_dietary_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_vdc_dishes_ins()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_ids text[];
begin
  select array_agg(distinct venue_id) into v_ids from new_rows;
  perform app_private.refresh_venue_dietary_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_vdc_dishes_upd()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_ids text[];
begin
  select array_agg(distinct v_id) into v_ids
  from (
    select n.venue_id as v_id
    from new_rows n join old_rows o on o.id = n.id
    where (n.archived_at is distinct from o.archived_at)
       or (n.merchant_draft is distinct from o.merchant_draft)
       or (n.price is distinct from o.price)
       or (n.venue_id is distinct from o.venue_id)
    union
    select o.venue_id as v_id
    from new_rows n join old_rows o on o.id = n.id
    where n.venue_id is distinct from o.venue_id
  ) t;
  perform app_private.refresh_venue_dietary_candidates(v_ids);
  return null;
end;
$$;

create or replace function app_private.trg_vdc_dishes_del()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_ids text[];
begin
  select array_agg(distinct venue_id) into v_ids from old_rows;
  perform app_private.refresh_venue_dietary_candidates(v_ids);
  return null;
end;
$$;

drop trigger if exists trg_vdc_ddf_ins on public.dish_dietary_flags;
create trigger trg_vdc_ddf_ins after insert on public.dish_dietary_flags
  referencing new table as new_rows for each statement execute function app_private.trg_vdc_ddf_ins();

drop trigger if exists trg_vdc_ddf_del on public.dish_dietary_flags;
create trigger trg_vdc_ddf_del after delete on public.dish_dietary_flags
  referencing old table as old_rows for each statement execute function app_private.trg_vdc_ddf_del();

drop trigger if exists trg_vdc_dishes_ins on public.dishes;
create trigger trg_vdc_dishes_ins after insert on public.dishes
  referencing new table as new_rows for each statement execute function app_private.trg_vdc_dishes_ins();

drop trigger if exists trg_vdc_dishes_upd on public.dishes;
create trigger trg_vdc_dishes_upd after update on public.dishes
  referencing old table as old_rows new table as new_rows for each statement execute function app_private.trg_vdc_dishes_upd();

drop trigger if exists trg_vdc_dishes_del on public.dishes;
create trigger trg_vdc_dishes_del after delete on public.dishes
  referencing old table as old_rows for each statement execute function app_private.trg_vdc_dishes_del();

truncate table app_private.venue_dietary_candidates;
insert into app_private.venue_dietary_candidates (dietary_flag_id, venue_id)
select distinct ddf.dietary_flag_id, d.venue_id
from public.dishes d
join public.dish_dietary_flags ddf on ddf.dish_id = d.id
where d.archived_at is null
  and not d.merchant_draft
  and d.price > 0
on conflict (dietary_flag_id, venue_id) do nothing;
analyze app_private.venue_dietary_candidates;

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
      where not public.catalog_entity_has_whole_hold_r32('venue', nv.venue_id)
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
          and (
            (v_dietary_count = 1 and exists (
              select 1 from app_private.venue_dietary_candidates vdc
              where vdc.dietary_flag_id = v_dietary_ids[1] and vdc.venue_id = k.id
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from app_private.venue_dietary_candidates vdc
              where vdc.venue_id = k.id and vdc.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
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
          and (
            (v_dietary_count = 1 and exists (
              select 1 from app_private.venue_dietary_candidates vdc
              where vdc.dietary_flag_id = v_dietary_ids[1] and vdc.venue_id = k.id
            ))
            or (v_dietary_count >= 2 and (
              select count(*) from app_private.venue_dietary_candidates vdc
              where vdc.venue_id = k.id and vdc.dietary_flag_id = any(v_dietary_ids)
            ) = v_dietary_count)
          )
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
            and public.dish_is_consumer_publishable_r32(
              d.id, d.venue_id, d.archived_at, d.merchant_draft,
              d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url,
              d.canonical_dish_id, d.variant_id, d.image_sha256
            )
        ) cand
        order by cand.must_order desc, cand.is_featured desc, cand.rating_avg desc, cand.review_count desc, cand.dish_id
        limit v_per_stall
      ) pick
      where not public.catalog_entity_has_whole_hold_r32('venue', nv.venue_id)
      limit (v_limit * 2)
    ),
    top_ids as materialized (
      select pk.dish_id, pk.distance_meters
      from picked_raw pk
      join public.dishes d on d.id = pk.dish_id
      order by pk.distance_meters asc, d.rating_avg desc nulls last, d.review_count desc, d.id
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
$function$
;

revoke all on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) from public;
grant execute on function public.get_top_picks_nearby_v1(
  double precision, double precision, integer, text, text[], numeric, text[], integer, integer
) to anon, authenticated, service_role;
