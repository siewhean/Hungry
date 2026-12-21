-- Speed round 15 on the live database: dish and stall search skip the old catalog copy, and dish
-- search groups chains on narrow keys. First the six new word indexes are built without blocking
-- searches or publishing (a few minutes), then one transaction compares twelve searches (and the
-- second page of some) before and after the code change and keeps it only if every answer is the
-- same. The speed is measured separately, with the frozen speed checker, before and after.
-- Undo: STEP=undo15.
\set ON_ERROR_STOP on
\timing on
set statement_timeout = 0;
-- Building an index without blocking still waits for searches that were already running when it
-- started (the warm-up job's searches can run for minutes). That wait blocks nobody, so allow it.
set lock_timeout = '15min';
set maintenance_work_mem = '256MB';
create extension if not exists btree_gin with schema extensions;
\echo '== 0. Remove any half-built index left by an earlier try'
select format('drop index concurrently if exists %I.%I', n.nspname, c.relname)
from pg_index i join pg_class c on c.oid = i.indexrelid join pg_namespace n on n.oid = c.relnamespace
where c.relname like '%release%trgm_idx' and not i.indisvalid
\gexec
\echo '== 1. Word indexes that start with the catalog copy (built without blocking)'
create index concurrently if not exists catalog_raw_dish_cards_release_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, name gin_trgm_ops);
create index concurrently if not exists catalog_raw_dish_cards_release_food_type_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, food_type gin_trgm_ops) where food_type is not null;
create index concurrently if not exists catalog_raw_dish_cards_release_venue_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, venue_name gin_trgm_ops);
create index concurrently if not exists catalog_raw_dish_cards_release_building_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, building_name gin_trgm_ops) where building_name is not null;
create index concurrently if not exists catalog_dish_search_names_release_name_trgm_idx
  on public.catalog_dish_search_names using gin (release_id, name gin_trgm_ops) with (fastupdate = off);
create index concurrently if not exists catalog_dish_search_names_release_food_type_trgm_idx
  on public.catalog_dish_search_names using gin (release_id, food_type gin_trgm_ops) with (fastupdate = off);
select c.relname as index_name, i.indisvalid as ready, pg_size_pretty(pg_relation_size(c.oid)) as size
from pg_index i join pg_class c on c.oid = i.indexrelid
where c.relname like '%release%trgm_idx' order by 1;
do $$
begin
  if exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid
             where c.relname like '%release%trgm_idx' and not i.indisvalid) then
    raise exception 'an index did not finish building; run STEP=undo15, then STEP=round15 again';
  end if;
end $$;
analyze public.catalog_raw_dish_cards;
analyze public.catalog_dish_search_names;
reset statement_timeout;
reset lock_timeout;
\echo '== 2. Same answers before and after, then keep it'
begin;
set local lock_timeout = '30s';
set local statement_timeout = '15min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r15_cases(n int, fn text, args text, page2 boolean, before_result jsonb, before_page2 jsonb) on commit drop;
insert into r15_cases(n, fn, args, page2) values
 (1, 'catalog_raw_dishes_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (2, 'catalog_raw_dishes_page', $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (3, 'catalog_raw_dishes_page', $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$, false),
 (4, 'catalog_raw_dishes_page', $$p_query => 'over', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (5, 'catalog_raw_dishes_page', $$p_query => 'nasi lemak', p_lat => 1.2840, p_lng => 103.8510, p_sort => 'nearby', p_limit => 24$$, true),
 (6, 'catalog_raw_dishes_page', $$p_query => 'kaya toast', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$, false),
 (7, 'catalog_raw_dishes_page', $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$, false),
 (8, 'catalog_raw_dishes_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_max_price => 5, p_sort => 'price', p_limit => 24$$, false),
 (21, 'catalog_raw_venues_page', $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, true),
 (22, 'catalog_raw_venues_page', $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$, false),
 (23, 'catalog_raw_venues_page', $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$, false),
 (24, 'catalog_raw_venues_page', $$p_query => 'kaya toast', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$, false);
do $$
declare r record; v jsonb; v2 jsonb;
begin
  for r in select * from r15_cases order by n loop
    execute format('select public.%I(%s)', r.fn, r.args) into v;
    update r15_cases set before_result = v where n = r.n;
    if r.page2 then
      if v->>'next_cursor' is null then raise exception 'search % has no second page to compare', r.n; end if;
      execute format('select public.%I(%s, p_cursor => %L)', r.fn, r.args, v->>'next_cursor') into v2;
      update r15_cases set before_page2 = v2 where n = r.n;
    end if;
  end loop;
end $$;
\ir 20261218140000_dish_search_round15.sql
do $$
declare r record; v jsonb; v2 jsonb;
begin
  for r in select * from r15_cases order by n loop
    execute format('select public.%I(%s)', r.fn, r.args) into v;
    if v is distinct from r.before_result then
      raise exception '% case % gives a different answer after round 15; nothing was changed', r.fn, r.n;
    end if;
    if r.page2 then
      execute format('select public.%I(%s, p_cursor => %L)', r.fn, r.args, v->>'next_cursor') into v2;
      if v2 is distinct from r.before_page2 then
        raise exception '% case % gives a different second page after round 15; nothing was changed', r.fn, r.n;
      end if;
    end if;
    raise notice '% case %: same answer (% items, second page %)',
      case when r.fn = 'catalog_raw_dishes_page' then 'dish search' else 'stall search' end, r.n,
      jsonb_array_length(v->'items'), case when r.page2 then 'same' else 'not checked' end;
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261218140000', 'dish_search_round15') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261218140000') is distinct from 'dish_search_round15' then
    raise exception 'migration version 20261218140000 is already used by another migration';
  end if;
end $$;
commit;
\ir dish_search_round15.sql
\echo 'ROUND 15 APPLIED'
