-- Removes old dish list copies (releases) that the app no longer reads.
-- Keeps the active release and the newest retired one (so a switch back is still possible).
-- Deleting a release also deletes its dish cards, venue cards and dish media (on delete cascade).
-- One release per transaction, so the write log stays small on a nearly full disk.
\timing on
set statement_timeout = 0;
\echo '== Releases that will be removed'
select id, created_at from public.catalog_releases
where status = 'retired'
  and id not in (select id from public.catalog_releases where status = 'retired' order by created_at desc limit 1)
order by created_at;
select format('delete from public.catalog_releases where id = %L and status = ''retired'';', id)
from public.catalog_releases
where status = 'retired'
  and id not in (select id from public.catalog_releases where status = 'retired' order by created_at desc limit 1)
order by created_at \gexec
\echo '== Clean up the freed space'
vacuum (analyze) public.catalog_raw_dish_cards;
vacuum (analyze) public.catalog_raw_venue_cards;
vacuum (analyze) public.catalog_raw_dish_media;
\echo '== Releases left'
select r.id, r.status, r.created_at, (select count(*) from public.catalog_raw_dish_cards c where c.release_id = r.id) as dish_cards
from public.catalog_releases r order by r.created_at desc;
\echo '== Vegetarian query timing after cleanup'
select count(*) from public.catalog_raw_dish_cards c
where c.release_id = (select id from public.catalog_releases where status = 'active' limit 1)
  and c.dietary_flags @> array['vegetarian']::text[]
  and c.food_category is distinct from 'Drinks'
  and st_dwithin(c.listing_location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
\echo 'PRUNE DONE'
