-- smoke: supabase/smoke/taste_vectors_and_rpc_repair.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; to be applied to the live Oracle database by hand with the owner's go-ahead.
-- Rollback: supabase/rollbacks/20261218190000_taste_vectors_and_rpc_repair.down.sql
-- Phase 1A: Repair broken taste RPCs, unify [0..10] vector scale, keep dish_taste_vectors.vector
-- synced with scalar axes, upgrade dishes_needing_taste_tags, implement atomic community shrinkage,
-- and add batch taste-vector hydration RPC for catalog surfaces.

-- 1. Canonical SQL L1 taste match (0..1), matching src/lib/ai/tasteEngine.ts tasteMatchPercent.
-- Stored in app_private so it is never exposed as an unrated anon PostgREST RPC.
create or replace function app_private.taste_match_score_l1(
  p_user double precision[],
  p_sweet numeric,
  p_spicy numeric,
  p_sour numeric,
  p_salty numeric,
  p_rich numeric,
  p_aromatic numeric
)
returns double precision
language sql
immutable
as $$
  select case
    when p_user is null or cardinality(p_user) <> 6 then 0.5::double precision
    else coalesce(
      (
        select
          sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
          / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
        from unnest(
          p_user,
          array[
            coalesce(p_sweet, 5.0)::double precision,
            coalesce(p_spicy, 5.0)::double precision,
            coalesce(p_sour, 5.0)::double precision,
            coalesce(p_salty, 5.0)::double precision,
            coalesce(p_rich, 5.0)::double precision,
            coalesce(p_aromatic, 5.0)::double precision
          ]
        ) as u(uv, dv)
      ),
      0.5::double precision
    )
  end;
$$;

revoke all on function app_private.taste_match_score_l1(double precision[], numeric, numeric, numeric, numeric, numeric, numeric) from public, anon, authenticated;

-- 2. Keep dish_taste_vectors.vector synchronized with scalar [0..10] axes on write.
create or replace function app_private.sync_dish_taste_vector_col()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  new.sweet := least(10, greatest(0, coalesce(new.sweet, 5)));
  new.spicy := least(10, greatest(0, coalesce(new.spicy, 5)));
  new.sour := least(10, greatest(0, coalesce(new.sour, 5)));
  new.salty := least(10, greatest(0, coalesce(new.salty, 5)));
  new.rich := least(10, greatest(0, coalesce(new.rich, 5)));
  new.aromatic := least(10, greatest(0, coalesce(new.aromatic, 5)));
  new.vector := array[
    new.sweet::double precision,
    new.spicy::double precision,
    new.sour::double precision,
    new.salty::double precision,
    new.rich::double precision,
    new.aromatic::double precision
  ]::extensions.vector(6);
  return new;
end;
$$;

revoke all on function app_private.sync_dish_taste_vector_col() from public, anon, authenticated;

drop trigger if exists trg_sync_dish_taste_vector_col on public.dish_taste_vectors;
create trigger trg_sync_dish_taste_vector_col
before insert or update of sweet, spicy, sour, salty, rich, aromatic
on public.dish_taste_vectors
for each row
execute function app_private.sync_dish_taste_vector_col();

-- Bounded backfill helper so existing vector IS NULL rows can be hydrated in safe chunks.
create or replace function app_private.backfill_null_dish_taste_vectors(
  p_limit integer default 10000
)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_updated integer := 0;
begin
  with target as (
    select dtv.dish_id
    from public.dish_taste_vectors dtv
    where dtv.vector is null
    order by dtv.dish_id
    limit least(greatest(coalesce(p_limit, 10000), 1), 25000)
  )
  update public.dish_taste_vectors dtv
  set vector = array[
    dtv.sweet::double precision,
    dtv.spicy::double precision,
    dtv.sour::double precision,
    dtv.salty::double precision,
    dtv.rich::double precision,
    dtv.aromatic::double precision
  ]::extensions.vector(6)
  from target
  where dtv.dish_id = target.dish_id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.backfill_null_dish_taste_vectors(integer) from public, anon, authenticated;

-- 3. Repair upsert_user_taste_vector (20261214091000 wrote to non-existent column & [0..1] scale).
create or replace function public.upsert_user_taste_vector(
  p_sweet numeric,
  p_spicy numeric,
  p_sour numeric,
  p_salty numeric,
  p_rich numeric,
  p_aromatic numeric
)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_sw numeric(4, 2) := round(least(10, greatest(0, coalesce(p_sweet, 5)))::numeric, 2);
  v_sp numeric(4, 2) := round(least(10, greatest(0, coalesce(p_spicy, 5)))::numeric, 2);
  v_so numeric(4, 2) := round(least(10, greatest(0, coalesce(p_sour, 5)))::numeric, 2);
  v_sa numeric(4, 2) := round(least(10, greatest(0, coalesce(p_salty, 5)))::numeric, 2);
  v_ri numeric(4, 2) := round(least(10, greatest(0, coalesce(p_rich, 5)))::numeric, 2);
  v_ar numeric(4, 2) := round(least(10, greatest(0, coalesce(p_aromatic, 5)))::numeric, 2);
  v_vec extensions.vector(6);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_vec := array[
    v_sw::double precision,
    v_sp::double precision,
    v_so::double precision,
    v_sa::double precision,
    v_ri::double precision,
    v_ar::double precision
  ]::extensions.vector(6);

  insert into public.user_taste_vectors (
    user_id, sweet, spicy, sour, salty, rich, aromatic, vector, updated_at
  )
  values (
    v_uid, v_sw, v_sp, v_so, v_sa, v_ri, v_ar, v_vec, now()
  )
  on conflict (user_id) do update
  set sweet = excluded.sweet,
      spicy = excluded.spicy,
      sour = excluded.sour,
      salty = excluded.salty,
      rich = excluded.rich,
      aromatic = excluded.aromatic,
      vector = excluded.vector,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

-- 4. Repair decide_for_me_candidates with real schema columns + L1 taste scoring.
create or replace function public.decide_for_me_candidates(
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 3000,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_user_arr double precision[];
  v_centre geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if p_lat is not null and p_lng is not null then
    v_centre := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  if v_uid is not null then
    select array[
      utv.sweet::double precision,
      utv.spicy::double precision,
      utv.sour::double precision,
      utv.salty::double precision,
      utv.rich::double precision,
      utv.aromatic::double precision
    ]
    into v_user_arr
    from public.user_taste_vectors utv
    where utv.user_id = v_uid;
  end if;

  return query
  with base as (
    select
      d.id::text as dish_id,
      d.name as dish_name,
      v.id::text as venue_id,
      v.name as venue_name,
      d.price,
      d.rating_avg as rating,
      d.review_count,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as image_url,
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
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      case
        when v_centre is not null and coalesce(v.location, b.location) is not null
          then st_distance(coalesce(v.location, b.location), v_centre)::integer
        else d.distance_meters
      end as distance_meters,
      case
        when v_user_arr is not null and dtv.dish_id is not null and coalesce(dtv.source, 'default') <> 'default'
          then
            0.5 + (
              coalesce(
                (
                  select
                    sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
                    / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
                  from unnest(
                    v_user_arr,
                    array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
                  ) as u(uv, dv)
                ),
                0.5::double precision
              ) - 0.5
            ) * case
              when coalesce(dtv.confidence, 0) >= 0.7 then power(least(dtv.confidence, 1)::double precision, 0.7)
              else least(0.25::double precision, coalesce(dtv.confidence, 0)::double precision * 0.8)
            end
        else 0.45::double precision
      end as taste_fit
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = d.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where public.dish_is_consumer_publishable_r32(
      d.id::text,
      d.venue_id::text,
      d.archived_at,
      d.merchant_draft,
      d.menu_approved_for_display,
      d.menu_rights_status,
      d.menu_source_url,
      d.canonical_dish_id::text,
      d.variant_id::text,
      d.image_sha256
    )
      and d.price > 0
      and (p_max_price is null or d.price <= p_max_price)
      and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
      and (
        v_centre is null
        or coalesce(v.location, b.location) is null
        or st_dwithin(coalesce(v.location, b.location), v_centre, coalesce(p_radius_meters, 3000))
      )
      and (
        cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
        or not exists (
          select 1
          from unnest(p_dietary_flags) as req(flag)
          where not exists (
            select 1
            from public.dish_dietary_flags ddf
            join public.dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id and df.slug::text = req.flag
          )
        )
      )
  )
  select
    base.dish_id,
    base.dish_name,
    base.venue_id,
    base.venue_name,
    base.price,
    base.rating,
    base.review_count,
    base.image_url,
    base.dietary_flags,
    base.taste_confidence,
    base.distance_meters
  from base
  order by
    (
      0.70 * base.taste_fit
      + 0.20 * least(1.0, greatest(0.0, coalesce(base.rating, 3.5)::double precision / 5.0))
      + 0.10 * case when base.image_url is not null then 1.0 else 0.0 end
    ) desc,
    base.dish_id
  limit v_limit;
end;
$$;

revoke all on function public.decide_for_me_candidates(double precision, double precision, integer, text[], numeric, text[], integer) from public;
grant execute on function public.decide_for_me_candidates(double precision, double precision, integer, text[], numeric, text[], integer) to anon, authenticated;

-- 5. Repair search_catalog_dishes_personalized with real schema columns + L1 taste scoring.
create or replace function public.search_catalog_dishes_personalized(
  p_query text default null,
  p_user_vector numeric[] default null,
  p_dietary_flags text[] default '{}',
  p_max_price numeric default null,
  p_exclude_dish_ids text[] default '{}',
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default 5000,
  p_limit integer default 24
)
returns table (
  dish_id text,
  dish_name text,
  venue_id text,
  venue_name text,
  price numeric,
  rating numeric,
  review_count integer,
  image_url text,
  dietary_flags text[],
  taste_confidence numeric,
  distance_meters integer
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  v_user_arr double precision[];
  v_centre geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_query text := nullif(btrim(p_query), '');
begin
  if p_lat is not null and p_lng is not null then
    v_centre := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  if p_user_vector is not null and array_length(p_user_vector, 1) = 6 then
    v_user_arr := array[
      least(10, greatest(0, coalesce(p_user_vector[1], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[2], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[3], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[4], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[5], 5)))::double precision,
      least(10, greatest(0, coalesce(p_user_vector[6], 5)))::double precision
    ];
  end if;

  return query
  with base as (
    select
      d.id::text as dish_id,
      d.name as dish_name,
      v.id::text as venue_id,
      v.name as venue_name,
      d.price,
      d.rating_avg as rating,
      d.review_count,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as image_url,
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
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then 0::numeric
        else coalesce(dtv.confidence, 0)::numeric
      end as taste_confidence,
      case
        when v_centre is not null and coalesce(v.location, b.location) is not null
          then st_distance(coalesce(v.location, b.location), v_centre)::integer
        else d.distance_meters
      end as distance_meters,
      case
        when v_user_arr is not null and dtv.dish_id is not null and coalesce(dtv.source, 'default') <> 'default'
          then
            0.5 + (
              coalesce(
                (
                  select
                    sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
                    / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
                  from unnest(
                    v_user_arr,
                    array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
                  ) as u(uv, dv)
                ),
                0.5::double precision
              ) - 0.5
            ) * case
              when coalesce(dtv.confidence, 0) >= 0.7 then power(least(dtv.confidence, 1)::double precision, 0.7)
              else least(0.25::double precision, coalesce(dtv.confidence, 0)::double precision * 0.8)
            end
        else 0.45::double precision
      end as taste_fit
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = d.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where public.dish_is_consumer_publishable_r32(
      d.id::text,
      d.venue_id::text,
      d.archived_at,
      d.merchant_draft,
      d.menu_approved_for_display,
      d.menu_rights_status,
      d.menu_source_url,
      d.canonical_dish_id::text,
      d.variant_id::text,
      d.image_sha256
    )
      and (v_query is null or d.name ilike '%' || v_query || '%' or v.name ilike '%' || v_query || '%')
      and (p_max_price is null or (d.price > 0 and d.price <= p_max_price))
      and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
      and (
        v_centre is null
        or coalesce(v.location, b.location) is null
        or st_dwithin(coalesce(v.location, b.location), v_centre, coalesce(p_radius_meters, 5000))
      )
      and (
        cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
        or not exists (
          select 1
          from unnest(p_dietary_flags) as req(flag)
          where not exists (
            select 1
            from public.dish_dietary_flags ddf
            join public.dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id and df.slug::text = req.flag
          )
        )
      )
  )
  select
    base.dish_id,
    base.dish_name,
    base.venue_id,
    base.venue_name,
    base.price,
    base.rating,
    base.review_count,
    base.image_url,
    base.dietary_flags,
    base.taste_confidence,
    base.distance_meters
  from base
  order by
    (
      0.65 * base.taste_fit
      + 0.25 * least(1.0, greatest(0.0, coalesce(base.rating, 3.5)::double precision / 5.0))
      + 0.10 * case when base.image_url is not null then 1.0 else 0.0 end
    ) desc,
    base.dish_id
  limit v_limit;
end;
$$;

revoke all on function public.search_catalog_dishes_personalized(text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer) from public;
grant execute on function public.search_catalog_dishes_personalized(text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer) to anon, authenticated;

-- 6. Repair get_taste_recommendations: fix source='default' confidence bug, remove vector IS NOT NULL blindness,
--    and score with taste_match_score_l1 while keeping exact return signature.
create or replace function public.get_taste_recommendations(
  p_surface text,
  p_user_vector double precision[],
  p_dietary_flags text[] default '{}'::text[],
  p_query text default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_meters integer default null,
  p_exclude_dish_ids text[] default '{}'::text[],
  p_limit integer default 20
)
returns table (
  dish_id text,
  match_score double precision,
  match_percent integer,
  match_reason text,
  is_serendipitous boolean,
  venue_id text,
  building_id text,
  venue_name text,
  unit_number text,
  floor text,
  name text,
  image_url text,
  blurhash text,
  distance_meters integer,
  rating numeric,
  review_count integer,
  price numeric,
  price_range text,
  food_type text,
  taste_tags text[],
  taste_vector jsonb,
  dietary_flags text[],
  latitude double precision,
  longitude double precision
)
language sql
volatile
security invoker
set search_path = public, extensions
as $$
  with params as (
    select
      coalesce(p_user_vector, array[5, 5, 5, 5, 5, 5]::double precision[]) as user_arr,
      coalesce(p_dietary_flags, '{}'::text[]) as dietary_flags,
      nullif(trim(coalesce(p_query, '')), '') as query,
      p_lat as lat,
      p_lng as lng,
      nullif(p_radius_meters, 0) as radius_filter_meters,
      greatest(coalesce(p_radius_meters, 2500), 1) as score_radius_meters,
      coalesce(p_exclude_dish_ids, '{}'::text[]) as exclude_dish_ids,
      greatest(coalesce(p_limit, 20), 1) as result_limit
  ),
  liked_tag_counts as (
    select lower(trim(tag)) as tag, count(*)::double precision as tag_count
    from user_favourite_dishes f
    join dishes d on d.id = f.dish_id
    cross join lateral unnest(d.taste_tags) as tag
    where f.user_id = auth.uid()
      and trim(tag) <> ''
    group by lower(trim(tag))
  ),
  tag_affinity as (
    select tag, tag_count / max(tag_count) over () as affinity
    from liked_tag_counts
  ),
  vector_candidates as (
    select
      d.id as dish_id,
      d.name,
      d.distance_meters,
      d.rating_avg,
      d.taste_tags,
      d.venue_id,
      d.building_id,
      v.name as venue_name,
      v.unit_number,
      v.floor,
      d.food_type,
      d.price,
      d.price_range,
      d.review_count,
      d.blurhash,
      public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as display_image_url,
      coalesce(v.latitude, b.latitude) as pin_latitude,
      coalesce(v.longitude, b.longitude) as pin_longitude,
      case
        when params.lat is not null and params.lng is not null then
          st_distance(
            coalesce(v.location, b.location),
            st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography
          )::integer
        else d.distance_meters
      end as distance_from_user,
      dtv.sweet,
      dtv.spicy,
      dtv.sour,
      dtv.salty,
      dtv.rich,
      dtv.aromatic,
      case
        when coalesce(dtv.source, 'default') = 'default' then 0::double precision
        else least(greatest(coalesce(dtv.confidence, 0)::double precision, 0), 1)
      end as confidence,
      coalesce(
        (
          select
            sum((1.0 + abs(u.uv - 5.0)) * greatest(0.0, 1.0 - abs(u.uv - u.dv) / 5.0))
            / nullif(sum(1.0 + abs(u.uv - 5.0)), 0.0)
          from unnest(
            params.user_arr,
            array[coalesce(dtv.sweet, 5.0)::double precision, coalesce(dtv.spicy, 5.0)::double precision, coalesce(dtv.sour, 5.0)::double precision, coalesce(dtv.salty, 5.0)::double precision, coalesce(dtv.rich, 5.0)::double precision, coalesce(dtv.aromatic, 5.0)::double precision]
          ) as u(uv, dv)
        ),
        0.5::double precision
      ) as vector_score,
      case
        when params.lat is not null and params.lng is not null then
          greatest(
            0,
            1 - (
              st_distance(
                b.location,
                st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography
              ) / params.score_radius_meters
            )
          )
        else greatest(0, 1 - (d.distance_meters::double precision / params.score_radius_meters))
      end as distance_score,
      least(greatest(d.rating_avg::double precision / 5, 0), 1) as rating_score
    from dishes d
    join dish_taste_vectors dtv on dtv.dish_id = d.id
    join venues v on v.id = d.venue_id
    join buildings b on b.id = d.building_id
    cross join params
    where coalesce(dtv.source, 'default') <> 'default'
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and not exists (select 1 from app_private.catalog_excluded_venues ex where ex.venue_id = d.venue_id)
      and not (d.id = any(params.exclude_dish_ids))
      and (
        cardinality(params.dietary_flags) = 0
        or not exists (
          select 1
          from unnest(params.dietary_flags) as requested(flag)
          where not exists (
            select 1
            from dish_dietary_flags ddf
            join dietary_flags df on df.id = ddf.dietary_flag_id
            where ddf.dish_id = d.id
              and df.slug::text = requested.flag
          )
        )
      )
      and (
        params.query is null
        or concat_ws(' ', d.name, v.name, array_to_string(d.taste_tags, ' ')) ilike '%' || params.query || '%'
      )
      and (
        params.radius_filter_meters is null
        or (
          params.lat is not null
          and params.lng is not null
          and st_dwithin(
            b.location,
            st_setsrid(st_makepoint(params.lng, params.lat), 4326)::geography,
            params.radius_filter_meters
          )
        )
        or (
          (params.lat is null or params.lng is null)
          and d.distance_meters <= params.radius_filter_meters
        )
      )
  ),
  tagged as (
    select
      vc.*,
      case
        when exists (select 1 from tag_affinity) then
          0.80 * vc.vector_score +
          0.20 * least(
            1,
            coalesce(
              (
                select sum(ta.affinity)
                from tag_affinity ta
                where ta.tag in (
                  select distinct lower(trim(t)) from unnest(vc.taste_tags) as t
                )
              ),
              0
            )
          )
        else vc.vector_score
      end as taste_score
    from vector_candidates vc
  ),
  scored as (
    select
      tg.dish_id,
      tg.venue_id,
      tg.building_id,
      tg.venue_name,
      tg.unit_number,
      tg.floor,
      tg.name,
      tg.display_image_url,
      tg.blurhash,
      tg.distance_from_user,
      tg.rating_avg,
      tg.review_count,
      tg.price,
      tg.price_range,
      tg.food_type,
      tg.taste_tags,
      tg.sweet,
      tg.spicy,
      tg.sour,
      tg.salty,
      tg.rich,
      tg.aromatic,
      tg.pin_latitude,
      tg.pin_longitude,
      (
        0.55 * (
          0.5 + (tg.taste_score - 0.5) * case
            when tg.confidence >= 0.7 then power(tg.confidence, 0.7)
            else least(0.30::double precision, tg.confidence * 0.9)
          end
        )
        + 0.15 * tg.distance_score
        + 0.20 * tg.rating_score
        + 0.10 * case when tg.display_image_url is not null then 1.0 else 0.3 end
      ) as match_score,
      case
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.spicy then 'Spicy profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.rich then 'Rich profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.aromatic then 'Aromatic profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.salty then 'Savory profile match'
        when greatest(tg.sweet, tg.spicy, tg.sour, tg.salty, tg.rich, tg.aromatic) = tg.sour then 'Tangy profile match'
        else 'Taste profile match'
      end as match_reason
    from tagged tg
  )
  select
    scored.dish_id,
    scored.match_score,
    greatest(0, least(100, round(scored.match_score * 100)::integer)) as match_percent,
    scored.match_reason,
    false as is_serendipitous,
    scored.venue_id,
    scored.building_id,
    scored.venue_name,
    scored.unit_number,
    scored.floor,
    scored.name,
    scored.display_image_url,
    scored.blurhash,
    scored.distance_from_user,
    scored.rating_avg,
    scored.review_count,
    scored.price,
    scored.price_range,
    scored.food_type,
    scored.taste_tags,
    jsonb_build_object(
      'sweet', scored.sweet,
      'spicy', scored.spicy,
      'sour', scored.sour,
      'salty', scored.salty,
      'rich', scored.rich,
      'aromatic', scored.aromatic
    ),
    coalesce((
      select array_agg(df.slug::text order by df.slug::text)
      from dish_dietary_flags ddf
      join dietary_flags df on df.id = ddf.dietary_flag_id
      where ddf.dish_id = scored.dish_id
    ), '{}'::text[]),
    scored.pin_latitude,
    scored.pin_longitude
  from scored
  order by scored.match_score desc, scored.dish_id
  limit (select result_limit from params);
$$;

revoke all on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) from public;
grant execute on function public.get_taste_recommendations(text, double precision[], text[], text, double precision, double precision, integer, text[], integer) to anon, authenticated;

-- 7. Atomic Bayesian shrinkage from community dish_taste_ratings -> dish_taste_vectors.
create or replace function app_private.apply_dish_taste_rating_shrinkage(
  p_prior_weight numeric default 3.0
)
returns integer
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_updated integer := 0;
  v_prior numeric := greatest(coalesce(p_prior_weight, 3.0), 0.5);
begin
  if to_regclass('public.dish_taste_ratings') is null then
    return 0;
  end if;

  with agg as (
    select
      r.dish_id,
      count(*)::numeric as n,
      avg(r.sweet)::numeric as sweet_avg,
      avg(r.spicy)::numeric as spicy_avg,
      avg(r.sour)::numeric as sour_avg,
      avg(r.salty)::numeric as salty_avg,
      avg(r.rich)::numeric as rich_avg,
      avg(r.aromatic)::numeric as aromatic_avg
    from public.dish_taste_ratings r
    group by r.dish_id
    having count(*) >= 3
  ),
  blended as (
    select
      a.dish_id,
      round(coalesce((coalesce(dtv.sweet, 5.0) * v_prior + coalesce(a.sweet_avg, dtv.sweet, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as sweet,
      round(coalesce((coalesce(dtv.spicy, 5.0) * v_prior + coalesce(a.spicy_avg, dtv.spicy, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as spicy,
      round(coalesce((coalesce(dtv.sour, 5.0) * v_prior + coalesce(a.sour_avg, dtv.sour, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as sour,
      round(coalesce((coalesce(dtv.salty, 5.0) * v_prior + coalesce(a.salty_avg, dtv.salty, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as salty,
      round(coalesce((coalesce(dtv.rich, 5.0) * v_prior + coalesce(a.rich_avg, dtv.rich, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as rich,
      round(coalesce((coalesce(dtv.aromatic, 5.0) * v_prior + coalesce(a.aromatic_avg, dtv.aromatic, 5.0) * a.n) / (v_prior + a.n), 5.0), 2) as aromatic,
      least(0.98, round((a.n / (a.n + v_prior))::numeric, 3)) as confidence
    from agg a
    left join public.dish_taste_vectors dtv on dtv.dish_id = a.dish_id
  )
  insert into public.dish_taste_vectors (
    dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source, updated_at
  )
  select
    b.dish_id, b.sweet, b.spicy, b.sour, b.salty, b.rich, b.aromatic,
    greatest(0.70, b.confidence), 'community', now()
  from blended b
  on conflict (dish_id) do update
  set sweet = excluded.sweet,
      spicy = excluded.spicy,
      sour = excluded.sour,
      salty = excluded.salty,
      rich = excluded.rich,
      aromatic = excluded.aromatic,
      confidence = greatest(public.dish_taste_vectors.confidence, excluded.confidence),
      source = 'community',
      updated_at = excluded.updated_at;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.apply_dish_taste_rating_shrinkage(numeric) from public, anon, authenticated;

-- 8. Upgrade dishes_needing_taste_tags to target unverified/category_baseline/default rows
--    and prioritize launch zones + photo-approved popular dishes.
drop function if exists public.dishes_needing_taste_tags(integer, text);
create or replace function public.dishes_needing_taste_tags(
  p_limit integer default 25,
  p_source text default 'gemini_tagging_v2',
  p_planning_areas text[] default null
)
returns table (
  dish_id text,
  dish_name text,
  description text,
  venue_name text,
  taste_tags text[],
  price numeric
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with area_filter as (
    select array_agg(lower(trim(a))) as areas
    from unnest(coalesce(p_planning_areas, '{}'::text[])) as a
    where nullif(trim(a), '') is not null
  )
  select
    d.id,
    d.name,
    d.description,
    v.name,
    d.taste_tags,
    d.price
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.buildings b on b.id = d.building_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  cross join area_filter af
  where d.archived_at is null
    and not d.merchant_draft
    and d.price > 0
    and (
      dtv.dish_id is null
      or coalesce(dtv.confidence, 0) < 0.7
      or coalesce(dtv.source, 'default') in ('default', 'category_baseline')
    )
    and not exists (
      select 1
      from public.dish_flavor_tags t
      where t.dish_id = d.id
        and t.tag_slug = 'taste_profile'
        and t.source = p_source
    )
  order by
    (
      af.areas is not null
      and cardinality(af.areas) > 0
      and lower(coalesce(v.planning_area, b.planning_area, '')) = any(af.areas)
    ) desc,
    (d.image_url is not null) desc,
    coalesce(d.must_order, false) desc,
    coalesce(d.review_count, 0) desc,
    d.id
  limit least(greatest(coalesce(p_limit, 25), 1), 500);
$$;

revoke all on function public.dishes_needing_taste_tags(integer, text, text[]) from public, anon, authenticated;
grant execute on function public.dishes_needing_taste_tags(integer, text, text[]) to service_role;

-- 9. Single-trip batch taste vector hydration RPC for catalog pages & endless rails (zero N+1).
create or replace function public.get_dish_taste_vectors_batch(
  p_dish_ids text[]
)
returns table (
  dish_id text,
  sweet numeric,
  spicy numeric,
  sour numeric,
  salty numeric,
  rich numeric,
  aromatic numeric,
  confidence numeric,
  source text
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    dtv.dish_id,
    dtv.sweet,
    dtv.spicy,
    dtv.sour,
    dtv.salty,
    dtv.rich,
    dtv.aromatic,
    case
      when coalesce(dtv.source, 'default') = 'default' then 0::numeric
      else coalesce(dtv.confidence, 0)::numeric
    end as confidence,
    dtv.source
  from public.dish_taste_vectors dtv
  where dtv.dish_id in (
    select distinct id
    from unnest(coalesce(p_dish_ids, '{}'::text[])) as id
    limit 100
  )
    and coalesce(dtv.source, 'default') <> 'default';
$$;

revoke all on function public.get_dish_taste_vectors_batch(text[]) from public;
grant execute on function public.get_dish_taste_vectors_batch(text[]) to anon, authenticated;

-- Ensure anon + authenticated can invoke publishability helper inside SECURITY INVOKER RPCs.
grant execute on function public.dish_is_consumer_publishable_r32(
  text, text, timestamptz, boolean, boolean, text, text, text, text, text
) to anon, authenticated;

-- 10. Rate limit rules for every public RPC in this migration.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/upsert_user_taste_vector', 1, 30, 'authenticated onboarding taste vector upsert'),
  ('rpc/decide_for_me_candidates', 20, 90, 'single-trip Decide Swipe Deck candidate query'),
  ('rpc/search_catalog_dishes_personalized', 30, 120, 'personalized catalog search with dietary, budget, and exclusion gates'),
  ('rpc/get_taste_recommendations', 20, 90, 'taste recommendations RPC'),
  ('rpc/get_dish_taste_vectors_batch', 60, 180, 'batch taste vector hydration for catalog dish pages')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

notify pgrst, 'reload schema';
