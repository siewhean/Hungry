-- Smoke for 20261217094000_speed_round7_stall_search_score_pairs: the change is in and stall search answers.
\set ON_ERROR_STOP on
do $$
begin
  if strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'Scored once per distinct name and food type (round 7)') = 0 then
    raise exception 'round 7 change missing from catalog_raw_venues_page';
  end if;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items;
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items_again;
\timing off
rollback;
\echo 'SPEED ROUND 7 SMOKE OK'
