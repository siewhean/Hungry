-- Speed round 6 on the live database: stall search reads a slim copy of the dish names. The same
-- transaction runs eight stall searches before and after the change and stops, changing nothing, if
-- any answer differs. Filling the slim table takes about a minute; publishing waits meanwhile.
-- Undo: supabase/rollbacks/20261217093000_speed_round6_stall_search_terms.down.sql.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
set local statement_timeout = '15min';
-- Take the locks the change needs first, so a running publish stops this at once instead of after the checks.
lock table public.catalog_releases, public.catalog_raw_dish_cards in share row exclusive mode;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table r6_cases(n int, args text, before_result jsonb, before_ms numeric) on commit drop;
insert into r6_cases(n, args) values
 (1, $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (2, $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (3, $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$),
 (4, $$p_query => 'mcdonalds', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (5, $$p_query => 'nasi lemak', p_lat => 1.2840, p_lng => 103.8510, p_sort => 'nearby', p_limit => 24$$),
 (6, $$p_query => 'bubble tea', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$),
 (7, $$p_query => 'chiken rce', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (8, $$p_query => 'fish soup', p_lat => 1.3404, p_lng => 103.7090, p_dietary_flags => array['halal'], p_sort => 'relevance', p_limit => 24$$);
do $$
declare r record; v jsonb; t0 timestamptz;
begin
  for r in select * from r6_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.catalog_raw_venues_page(%s)', r.args) into v;
    update r6_cases set before_result = v, before_ms = round(extract(epoch from clock_timestamp() - t0) * 1000) where n = r.n;
  end loop;
end $$;
\ir 20261217093000_speed_round6_stall_search_terms.sql
do $$
declare r record; v jsonb; t0 timestamptz; ms numeric;
begin
  for r in select * from r6_cases order by n loop
    t0 := clock_timestamp();
    execute format('select public.catalog_raw_venues_page(%s)', r.args) into v;
    ms := round(extract(epoch from clock_timestamp() - t0) * 1000);
    if v->'items' is distinct from r.before_result->'items' or v->'match_count' is distinct from r.before_result->'match_count' then
      raise exception 'stall search % gives a different answer after round 6; nothing was changed', r.n;
    end if;
    raise notice 'stall search % same answer (% stalls), % ms before, % ms after', r.n, jsonb_array_length(v->'items'), r.before_ms, ms;
  end loop;
end $$;
insert into supabase_migrations.schema_migrations (version, name)
values ('20261217093000', 'speed_round6_stall_search_terms') on conflict do nothing;
do $$
begin
  if (select name from supabase_migrations.schema_migrations where version = '20261217093000') is distinct from 'speed_round6_stall_search_terms' then
    raise exception 'migration version 20261217093000 is already used by another migration';
  end if;
end $$;
commit;
\ir speed_round6_stall_search_terms.sql
\echo 'ROUND 6 APPLIED'
