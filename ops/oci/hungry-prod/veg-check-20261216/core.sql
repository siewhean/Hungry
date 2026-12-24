-- Read only: the core of the dish list query near Pioneer MRT, with and without the vegetarian filter.
\set rel '(select id from public.catalog_releases where status = ''active'' limit 1)'
\echo '== WITH vegetarian'
explain (analyze, buffers off, costs off, timing off, summary on)
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel
  and c.dietary_flags @> array['vegetarian']::text[]
  and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== WITHOUT vegetarian'
explain (analyze, buffers off, costs off, timing off, summary on)
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = :rel
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo '== Indexes on the dish cards'
select indexname, left(indexdef, 150) from pg_indexes where tablename = 'catalog_raw_dish_cards' order by 1;
select count(*) as cards_all_releases, count(distinct release_id) as releases from public.catalog_raw_dish_cards;
