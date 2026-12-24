-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/search_map_personalisation_and_catalog_hygiene.sql
-- Search personalisation RPC (dietary, max_price, exclude_dish_ids, hnsw.iterative_scan)
-- and pre-publish catalogue hygiene check helper.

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
set search_path = ''
as $$
declare
  v_user_vec extensions.vector(6);
  v_centre extensions.geography;
  v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_query text := nullif(btrim(p_query), '');
begin
  if p_lat is not null and p_lng is not null then
    v_centre := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  if p_user_vector is not null and array_length(p_user_vector, 1) = 6 then
    v_user_vec := array[
      least(10, greatest(0, coalesce(p_user_vector[1], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[2], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[3], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[4], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[5], 5))) / 10.0,
      least(10, greatest(0, coalesce(p_user_vector[6], 5))) / 10.0
    ]::extensions.vector(6);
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
    and (v_query is null or d.name ilike '%' || v_query || '%' or v.name ilike '%' || v_query || '%')
    and (p_max_price is null or (d.price > 0 and d.price <= p_max_price))
    and (
      cardinality(coalesce(p_dietary_flags, '{}'::text[])) = 0
      or coalesce(d.dietary_flags, '{}'::text[]) @> p_dietary_flags
    )
    and not (d.id::text = any(coalesce(p_exclude_dish_ids, '{}'::text[])))
    and (
      v_centre is null
      or v.location is null
      or extensions.st_dwithin(v.location, v_centre, coalesce(p_radius_meters, 5000))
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

revoke all on function public.search_catalog_dishes_personalized(
  text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer
) from public;
grant execute on function public.search_catalog_dishes_personalized(
  text, numeric[], text[], numeric, text[], double precision, double precision, integer, integer
) to anon, authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values (
  'rpc/search_catalog_dishes_personalized',
  30,
  120,
  'personalized catalog search with dietary, budget, and exclusion gates'
)
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;

-- Pre-publish SLA check: 0 third-party delivery CDN URLs allowed on released dish cards.
create or replace function app_private.assert_catalog_release_hygiene(p_release_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bad_cdn_count integer := 0;
begin
  select count(*)::integer
  into v_bad_cdn_count
  from public.catalog_raw_dish_cards c
  where c.release_id = p_release_id
    and coalesce(c.image_url, '') ~* '(food-cms\.grab\.com|food\.grab\.com|d1sag4ddilekf6\.cloudfront\.net|images\.deliveryhero\.io|foodpanda\.)';

  if v_bad_cdn_count > 0 then
    raise exception 'catalog hygiene violation: % rows contain blocked delivery CDN image URLs', v_bad_cdn_count;
  end if;

  return true;
end;
$$;

revoke all on function app_private.assert_catalog_release_hygiene(uuid) from public, anon, authenticated;
