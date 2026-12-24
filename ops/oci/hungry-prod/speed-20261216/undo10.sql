-- Undo speed round 10: suggestions and stall menu pages go back to their round 9 bodies, the
-- (release, food type) index is removed, and if round 10 retired the round 6 slim search table it is
-- refilled from the dish cards and its copy triggers switched back on (publishing and release removal
-- wait while that runs, a few minutes).
\set ON_ERROR_STOP on
\timing on
set statement_timeout = 0;
set lock_timeout = 0;
-- Without blocking searches; the rollback's own drop is then a no-op.
drop index concurrently if exists public.catalog_raw_dish_cards_release_food_type_idx;
reset statement_timeout;
reset lock_timeout;
begin;
set local lock_timeout = '30s';
set local statement_timeout = '30min';
lock table public.catalog_releases, public.catalog_raw_dish_cards in share row exclusive mode;
\ir 20261217097000_speed_round10_suggest_menu.down.sql
delete from supabase_migrations.schema_migrations where version = '20261217097000' and name = 'speed_round10_suggest_menu';
commit;
select pg_size_pretty(pg_total_relation_size('public.catalog_dish_search_terms')) as slim_table_now;
\echo 'ROUND 10 UNDONE'
