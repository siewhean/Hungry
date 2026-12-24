-- Round 16, before the dish migration: builds the two full word indexes without blocking anything.
-- Not in a transaction. About the size of the two partial ones they replace (93 MB on 2026-12-22).
\set ON_ERROR_STOP on
set statement_timeout = 0;
set lock_timeout = '10s';
create index concurrently if not exists catalog_raw_dish_cards_release_food_type_word_idx
  on public.catalog_raw_dish_cards using gin (release_id, food_type extensions.gin_trgm_ops);
create index concurrently if not exists catalog_raw_dish_cards_release_building_name_word_idx
  on public.catalog_raw_dish_cards using gin (release_id, building_name extensions.gin_trgm_ops);
do $$ begin
  if (select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid
      where c.relname in ('catalog_raw_dish_cards_release_food_type_word_idx', 'catalog_raw_dish_cards_release_building_name_word_idx') and i.indisvalid) <> 2 then
    raise exception 'an index build was interrupted; drop the invalid one concurrently and run this again';
  end if;
end $$;
