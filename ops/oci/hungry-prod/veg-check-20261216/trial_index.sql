-- Trial only: everything here is undone at the end with ROLLBACK.
-- 1) runs the slow vegetarian query again (to see if the first run was only a cold start),
-- 2) adds a dietary tag index inside the transaction and runs it again,
-- 3) times the app's Vegetarian dish list as the newest signed-in user, then undoes it all.
\timing on
\set rel '(select id from public.catalog_releases where status = ''active'' limit 1)'
begin;
set local statement_timeout = 0;
\echo '== 1. Vegetarian query again, no new index'
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel and c.dietary_flags @> array['vegetarian']::text[]
  and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== 2. Build the trial index'
create index catalog_raw_dish_cards_dietary_flags_gin_idx on public.catalog_raw_dish_cards using gin (dietary_flags);
\echo '== 3. Vegetarian query with the index'
explain (analyze, costs off, timing off, summary on)
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel and c.dietary_flags @> array['vegetarian']::text[]
  and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== 4. The app Vegetarian dish list, signed in'
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users order by last_sign_in_at desc nulls last limit 1), 'role', 'authenticated')::text, true) is not null as claims_set;
set local role authenticated;
select jsonb_array_length(coalesce(x->'items', '[]'::jsonb)) as dishes, left(x->'items'->0->>'name', 40) as first_dish
from (select public.catalog_raw_dishes_page(p_lat => 1.3376, p_lng => 103.6973, p_radius_meters => 3000,
        p_dietary_flags => array['vegetarian'], p_sort => 'nearby', p_limit => 48) as x) s;
rollback;
\echo 'INDEX TRIAL DONE: everything above was undone'
