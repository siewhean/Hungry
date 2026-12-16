-- Speed round 4 on the live database: dish search scores each dish once. The same transaction runs
-- six searches before and after the change and stops, changing nothing, if any answer differs.
-- Undo: supabase/rollbacks/20261217091000_speed_round4_dish_search.down.sql.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '10s';
set local statement_timeout = '5min';
-- The search functions refuse callers with no app role; act as a guest for the before and after checks.
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r4_cases(n int, args text, before_result jsonb, after_result jsonb) on commit drop;
insert into r4_cases(n, args) values
 (1, $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (2, $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (3, $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$),
 (4, $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'nearby', p_limit => 24$$),
 (5, $$p_query => 'nasi lemak', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$),
 (6, $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_max_price => 5, p_sort => 'price', p_limit => 24$$);
do $$
declare r record; v jsonb;
begin
  for r in select * from r4_cases loop
    execute format('select public.catalog_raw_dishes_page(%s)', r.args) into v;
    update r4_cases set before_result = v where n = r.n;
  end loop;
end $$;
\ir 20261217091000_speed_round4_dish_search.sql
do $$
declare r record; v jsonb;
begin
  for r in select * from r4_cases loop
    execute format('select public.catalog_raw_dishes_page(%s)', r.args) into v;
    if v->'items' is distinct from r.before_result->'items' or v->'match_count' is distinct from r.before_result->'match_count' then
      raise exception 'search % gives a different answer after round 4; nothing was changed', r.n;
    end if;
    raise notice 'search % same answer (% items)', r.n, jsonb_array_length(v->'items');
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217091000', 'speed_round4_dish_search') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217091000') is distinct from 'speed_round4_dish_search' then
    raise exception 'migration version 20261217091000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round4_dish_search.sql
\echo 'ROUND 4 APPLIED'
