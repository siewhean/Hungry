-- Hungry: why the search page is slow to show dishes and stalls (read only, rolled back).
-- Prints the plan of every statement over 50 ms inside dish and stall search, with real row counts,
-- and the photo address of every card on the first page (search-page-check.sh times those photos).
\set ON_ERROR_STOP off
\set ON_ERROR_ROLLBACK on
\pset pager off
begin;
set local statement_timeout = '2min';
load 'auto_explain';
set local auto_explain.log_min_duration = 50;
set local auto_explain.log_analyze = on;
set local auto_explain.log_buffers = on;
set local auto_explain.log_timing = on;
set local auto_explain.log_nested_statements = on;
set local auto_explain.log_format = 'text';
set local client_min_messages = log;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
\timing on
\echo '######## 1. Dishes tab: chicken rice'
select jsonb_array_length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as dishes;
\echo '######## 2. Stalls tab: chicken rice'
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stalls;
\echo '######## 3. Dishes tab: laksa'
select jsonb_array_length(public.catalog_raw_dishes_page(p_query => 'laksa', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as dishes;
set local client_min_messages = notice;
\timing off
\echo '######## 4. Photo addresses on the first page'
\pset format unaligned
\pset tuples_only on
select 'PHOTO dish ' || (e->>'image_url') from jsonb_array_elements(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') e where e->>'image_url' is not null;
select 'PHOTO stall ' || (e->>'image_url') from jsonb_array_elements(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') e where e->>'image_url' is not null;
\pset tuples_only off
\pset format aligned
rollback;
\echo '######## 5. Catalog size and what else runs'
select status, count(*), max(dish_total) from public.catalog_releases group by status;
select pid, now() - query_start as running_for, left(regexp_replace(query, '\s+', ' ', 'g'), 100) from pg_stat_activity where state = 'active' and pid <> pg_backend_pid() and now() - query_start > interval '2 seconds';
