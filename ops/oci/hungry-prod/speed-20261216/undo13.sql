-- Undo round 13: dish search lists every outlet again.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '30s';
\ir 20261218120000_dish_search_one_per_brand.down.sql
commit;
\echo 'ROUND 13 UNDONE'
