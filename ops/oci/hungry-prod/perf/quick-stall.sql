-- Quick check of stall search after round 6 (read only). Times each search 3 times as a guest,
-- then prints the plan of one slow search.
\pset pager off
begin;
set local statement_timeout = '2min';
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table q(n int, args text);
insert into q values
 (1, $$p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (2, $$p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24$$),
 (3, $$p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_sort => 'relevance', p_limit => 24$$),
 (4, $$p_query => 'bubble tea', p_lat => 1.3521, p_lng => 103.9440, p_sort => 'relevance', p_limit => 24$$);
do $$
declare r record; t0 timestamptz; i int; v jsonb; ms text;
begin
  for r in select * from q order by n loop
    ms := '';
    for i in 1..3 loop
      t0 := clock_timestamp();
      execute format('select public.catalog_raw_venues_page(%s)', r.args) into v;
      ms := ms || round(extract(epoch from clock_timestamp() - t0) * 1000) || ' ms  ';
    end loop;
    raise notice 'stall search %: %', r.n, ms;
  end loop;
end $$;
select count(*) as search_rows, count(distinct release_id) as releases from public.catalog_dish_search_terms;
select relname, n_live_tup, n_dead_tup, last_analyze, last_autoanalyze from pg_stat_user_tables where relname = 'catalog_dish_search_terms';
set local auto_explain.log_min_duration = 200;
set local auto_explain.log_analyze = on;
set local auto_explain.log_buffers = on;
set local auto_explain.log_nested_statements = on;
set local client_min_messages = log;
select length(public.catalog_raw_venues_page(p_query => 'noodle', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)::text);
rollback;
