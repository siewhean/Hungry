-- Undo speed round 9: dish search goes back to the round 4 body and old releases are removed hourly again.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
\ir 20261217096000_speed_round9_dish_search_names.down.sql
delete from supabase_migrations.schema_migrations where version = '20261217096000' and name = 'speed_round9_dish_search_names';
commit;
\echo 'ROUND 9 UNDONE'
