-- Undo round 15: dish search sorts the full cards again (round 14), and the six new word indexes
-- are dropped without blocking searches.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '30s';
\ir 20261218140000_dish_search_round15.down.sql
commit;
set lock_timeout = '15min';
drop index concurrently if exists public.catalog_raw_dish_cards_release_name_trgm_idx;
drop index concurrently if exists public.catalog_raw_dish_cards_release_food_type_trgm_idx;
drop index concurrently if exists public.catalog_raw_dish_cards_release_venue_name_trgm_idx;
drop index concurrently if exists public.catalog_raw_dish_cards_release_building_name_trgm_idx;
drop index concurrently if exists public.catalog_dish_search_names_release_name_trgm_idx;
drop index concurrently if exists public.catalog_dish_search_names_release_food_type_trgm_idx;
\echo 'ROUND 15 UNDONE'
