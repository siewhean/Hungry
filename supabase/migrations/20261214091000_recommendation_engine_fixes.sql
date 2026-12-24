-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/recommendation_engine_fixes.sql
-- Recommendation engine & onboarding taste-seeding fixes (local migration).

-- 1. Onboarding taste vector upsert RPC for authenticated users.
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
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_vec extensions.vector(6);
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_vec := array[
    least(10, greatest(0, coalesce(p_sweet, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_spicy, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_sour, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_salty, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_rich, 5))) / 10.0,
    least(10, greatest(0, coalesce(p_aromatic, 5))) / 10.0
  ]::extensions.vector(6);

  insert into public.user_taste_vectors (user_id, taste_vector, updated_at)
  values (v_uid, v_vec, now())
  on conflict (user_id) do update
  set taste_vector = excluded.taste_vector,
      updated_at = excluded.updated_at;
end;
$$;

revoke all on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.upsert_user_taste_vector(numeric, numeric, numeric, numeric, numeric, numeric) to authenticated;

-- 2. Single-trip Decide Swipe Deck candidate RPC (VOLATILE + rate-limited).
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
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_user_vec extensions.vector(6);
  v_centre extensions.geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
begin
  if p_lat is not null and p_lng is not null then
    v_centre := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  if v_uid is not null then
    select utv.taste_vector
    into v_user_vec
    from public.user_taste_vectors utv
    where utv.user_id = v_uid;
  end if;

  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  return query
  select
    d.id::text as dish_id,
    d.name as dish_name,
    v.id::text as venue_id,
    v.name as venue_name,
    d.price,
    d.rating,
    d.review_count,
    d.image_url,
    coalesce(d.dietary_flags, '{}'::text[]) as dietary_flags,
    coalesce(d.taste_confidence, 0) as taste_confidence,
    case
      when v_centre is not null and v.location is not null
        then extensions.st_distance(v.location, v_centre)::integer
      else null
    end as distance_meters
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
  where public.dish_is_consumer_publishable_r32(
    d.id::text,
    d.venue_id::text,
    d.archived_at,
    d.merchant_draft,
    v.menu_approved,
    v.menu_rights_status,
    v.menu_source_url,
    d.canonical_dish_id::text,
    d.variant_id::text,
    d.image_sha256
  )
    and d.price > 0
    and (p_max_price is null or d.price <= p_max_price)
    and (
      cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
      or coalesce(d.dietary_flags, '{}'::text[]) @> p_dietary_flags
    )
    and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
    and (
      v_centre is null
      or v.location is null
      or extensions.st_dwithin(v.location, v_centre, coalesce(p_radius_meters, 3000))
    )
  order by
    case
      when v_user_vec is not null and dtv.taste_vector is not null and coalesce(d.taste_confidence, 0) > 0
        then (dtv.taste_vector <=> v_user_vec)
      else 1.0
    end asc,
    d.rating desc nulls last,
    d.id
  limit v_limit;
end;
$$;

revoke all on function public.decide_for_me_candidates(
  double precision,
  double precision,
  integer,
  text[],
  numeric,
  text[],
  integer
) from public;
grant execute on function public.decide_for_me_candidates(
  double precision,
  double precision,
  integer,
  text[],
  numeric,
  text[],
  integer
) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values
  ('rpc/upsert_user_taste_vector', 1, 30, 'authenticated onboarding taste vector upsert'),
  ('rpc/decide_for_me_candidates', 20, 90, 'single-trip Decide Swipe Deck candidate query')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- 3. Bayesian shrinkage helper from community dish_taste_ratings -> dish_taste_vectors.
create or replace function app_private.apply_dish_taste_rating_shrinkage(
  p_prior_weight numeric default 3.0
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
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
  )
  update public.dishes d
  set taste_confidence = least(1.0, round((agg.n / (agg.n + p_prior_weight))::numeric, 3))
  from agg
  where d.id = agg.dish_id;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function app_private.apply_dish_taste_rating_shrinkage(numeric) from public, anon, authenticated;
