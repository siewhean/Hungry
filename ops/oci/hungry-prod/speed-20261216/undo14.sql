-- Undo round 14: dish search groups by the exact stall name again (round 13).
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '30s';
\ir 20261218130000_dish_search_brand_prefix.down.sql
commit;
\echo 'ROUND 14 UNDONE'
