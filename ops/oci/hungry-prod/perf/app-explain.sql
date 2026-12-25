-- Hungry speed audit: query plans inside the slow reads (read only, rolled back).
-- auto_explain is already loaded on the live database; this turns it on for this session only and
-- prints the plan of every statement inside each call that takes over 50 ms, with real row counts.
\set ON_ERROR_STOP off
\set ON_ERROR_ROLLBACK on
\pset pager off
begin;
set local statement_timeout = '2min';
set local jit = on;
load 'auto_explain';
set local auto_explain.log_min_duration = 50;
set local auto_explain.log_analyze = on;
set local auto_explain.log_buffers = on;
set local auto_explain.log_timing = on;
set local auto_explain.log_nested_statements = on;
set local auto_explain.log_format = 'text';
set local client_min_messages = log;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
create temp table ex_venue as
  select c.venue_id from public.catalog_raw_dish_cards c
  join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
  group by c.venue_id order by count(*) desc limit 1;
\echo '######## A. Home: discovery feed, first 10'
select count(*) from public.get_discovery_feed_by_location(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 3000, p_limit => 10);
\echo '######## B. Search: suggest chick'
select public.catalog_suggest('chick', 8);
\echo '######## C. Stall page: first menu page'
select count(*) from public.get_stall_menu_page((select venue_id from ex_venue), null, 20);
\echo '######## D. Search: stalls chicken rice'
select length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)::text);
\echo '######## E. Search: dishes chicken rice'
select length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)::text);
\echo '######## F. Home: halal chip'
select length(public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_radius_meters => 5000, p_dietary_flags => array['halal'], p_sort => 'quality', p_limit => 24)::text);
rollback;
\echo '######## Definitions'
select p.oid::regprocedure as fn, p.prolang::regproc as lang, p.prosecdef as definer, p.proconfig
from pg_proc p where p.proname in ('get_discovery_feed_by_location','catalog_suggest','get_stall_menu_page','catalog_discovery_candidate_venues_r42');
select pg_get_functiondef(p.oid) from pg_proc p where p.proname in ('get_discovery_feed_by_location','catalog_suggest','get_stall_menu_page');
