-- Applies speed round 2 on the live database. Old catalog releases are removed first, so the new
-- index is built on the smaller table. Undo: the two files in supabase/rollbacks (removed releases
-- cannot come back; a publish rebuilds the current catalog at any time).
\set ON_ERROR_STOP on
\timing on
\echo '== 1. Release clean-up function and its hourly job'
begin;
\ir 20261216231000_catalog_release_retention.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261216231000', 'catalog_release_retention') on conflict do nothing;
commit;
\echo '== 2. Remove old releases (one per line; an empty result means nothing left to remove)'
set statement_timeout = 0;
select app_private.catalog_prune_old_releases() as removed_release;
select app_private.catalog_prune_old_releases() as removed_release;
select app_private.catalog_prune_old_releases() as removed_release;
select app_private.catalog_prune_old_releases() as removed_release;
select app_private.catalog_prune_old_releases() as removed_release;
\echo '== 3. Clean up the freed space (a few minutes)'
vacuum (analyze) public.catalog_raw_dish_cards;
vacuum (analyze) public.catalog_raw_venue_cards;
vacuum (analyze) public.catalog_raw_dish_media;
\echo '== 4. Location indexes, dropped unused indexes and the Nearest bound'
begin;
\ir 20261216232000_speed_round2_catalog.sql
insert into supabase_migrations.schema_migrations (version, name)
values ('20261216232000', 'speed_round2_catalog') on conflict do nothing;
commit;
\ir catalog_release_retention.sql
\ir speed_round2_catalog.sql
select pg_size_pretty(pg_total_relation_size('public.catalog_raw_dish_cards')) as dish_cards_now;
\echo 'ROUND 2 APPLIED'
