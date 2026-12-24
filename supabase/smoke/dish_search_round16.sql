-- Smoke for 20261223090000_dish_search_round16: every query word is looked up, both new word indexes
-- are ready, and a two-word search still works in either word order. Read-only.
\set ON_ERROR_STOP on
begin read only;
set local request.jwt.claims = '{"role":"anon"}';
do $$
declare v_a jsonb; v_b jsonb;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'v_by_word := v_n >= 2') = 0 then
    raise exception 'dish search does not look up every word';
  end if;
  if (select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid
      where c.relname in ('catalog_raw_dish_cards_release_food_type_word_idx',
                          'catalog_raw_dish_cards_release_building_name_word_idx')
        and i.indisvalid and i.indpred is null) <> 2 then
    raise exception 'the two full word indexes are not both ready';
  end if;
  if to_regclass('public.catalog_raw_dish_cards_release_food_type_trgm_idx') is not null
     or to_regclass('public.catalog_raw_dish_cards_release_building_name_trgm_idx') is not null then
    raise exception 'a partial word index is still there; searches would fall back to one word';
  end if;
  v_a := public.catalog_raw_dishes_page(p_query => 'chicken rice', p_sort => 'price', p_limit => 24);
  v_b := public.catalog_raw_dishes_page(p_query => 'rice chicken', p_sort => 'price', p_limit => 24);
  if v_a->'match_count' is distinct from v_b->'match_count' then
    raise exception 'word order changes the number of matches: % and %', v_a->'match_count', v_b->'match_count';
  end if;
  if exists (select 1 from jsonb_array_elements(v_a->'items') i where i->>'release_id' <> v_a->>'release_id') then
    raise exception 'a card from another catalog copy was returned';
  end if;
end $$;
rollback;
\echo 'DISH SEARCH ROUND 16 SMOKE OK'
