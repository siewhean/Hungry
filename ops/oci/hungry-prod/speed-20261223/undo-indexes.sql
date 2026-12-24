-- Round 16 undo, before the rollback file: builds the partial word indexes again without blocking anything.
\set ON_ERROR_STOP on
set statement_timeout = 0;
set lock_timeout = '10s';
create index concurrently if not exists catalog_raw_dish_cards_release_food_type_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, food_type extensions.gin_trgm_ops) where food_type is not null;
create index concurrently if not exists catalog_raw_dish_cards_release_building_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, building_name extensions.gin_trgm_ops) where building_name is not null;
