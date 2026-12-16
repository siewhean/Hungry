-- Smoke for 20261217091000_speed_round4_dish_search: the patch is in and dish search answers.
\set ON_ERROR_STOP on
do $$
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'name_hits as materialized') = 0 then
    raise exception 'round 4 patch missing from catalog_raw_dishes_page';
  end if;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_dishes_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as dish_items;
\timing off
rollback;
\echo 'SPEED ROUND 4 SMOKE OK'
