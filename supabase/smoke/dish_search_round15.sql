-- Smoke for 20261218140000_dish_search_round15: the release-first word indexes are ready, dish
-- search groups on narrow keys, and no chain dish repeats on the first two pages.
\set ON_ERROR_STOP on
do $$
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'kept_ids as materialized') = 0 then
    raise exception 'dish search does not group on narrow keys';
  end if;
  if (select count(*) from pg_index i join pg_class c on c.oid = i.indexrelid
      where c.relname like '%release%trgm_idx' and i.indisvalid) < 6 then
    raise exception 'not all six release-first word indexes are ready';
  end if;
end $$;
\ir dish_search_brand_prefix.sql
\echo 'DISH SEARCH ROUND 15 SMOKE OK'
