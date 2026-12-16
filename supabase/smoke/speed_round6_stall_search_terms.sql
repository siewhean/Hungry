-- Smoke for 20261217093000_speed_round6_stall_search_terms: the slim table matches the active
-- release's cards, stall search reads it, and answers.
\set ON_ERROR_STOP on
do $$
declare v_release uuid; v_cards bigint; v_terms bigint;
begin
  select id into v_release from public.catalog_releases where status = 'active';
  select count(*) into v_cards from public.catalog_raw_dish_cards where release_id = v_release;
  select count(*) into v_terms from public.catalog_dish_search_terms where release_id = v_release;
  if v_cards <> v_terms then
    raise exception 'search terms % rows, cards % rows for the active release', v_terms, v_cards;
  end if;
  if strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'from public.catalog_dish_search_terms dc') = 0 then
    raise exception 'stall search does not read catalog_dish_search_terms';
  end if;
  raise notice 'active release: % cards, % search rows', v_cards, v_terms;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items;
\timing off
rollback;
\echo 'SPEED ROUND 6 SMOKE OK'
