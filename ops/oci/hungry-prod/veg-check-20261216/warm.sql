-- Read only: is the vegetarian search slow only the first time (data read from disk)?
\timing on
\set rel '(select id from public.catalog_releases where status = ''active'' limit 1)'
\echo '== Pioneer, run 1'
explain (analyze, buffers, costs off, timing off, summary on)
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel and c.dietary_flags @> array['vegetarian']::text[] and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== Pioneer, run 2'
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel and c.dietary_flags @> array['vegetarian']::text[] and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== Bishan, run 1 (a new area)'
explain (analyze, buffers, costs off, timing off, summary on)
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel and c.dietary_flags @> array['vegetarian']::text[] and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.8485, 1.3508), 4326)::geography, 3000);
\echo '== Bishan, no vegetarian filter'
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.8485, 1.3508), 4326)::geography, 3000);
\echo 'WARM CHECK DONE'
