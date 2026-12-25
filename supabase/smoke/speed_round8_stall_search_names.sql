-- Smoke for 20261217095000_speed_round8_stall_search_names: the per-name table matches the active
-- release's dish cards, stall search reads it, and answers. (It compared with the round 6 slim search
-- rows until round 10 retired them; the dish cards are what both copy.)
\set ON_ERROR_STOP on
do $$
declare v_release uuid; v_names bigint; v_diff bigint;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'one row per distinct dish name and food type (round 8)') = 0 then
    raise exception 'round 8 change missing from catalog_raw_venues_page';
  end if;
  select id into v_release from public.catalog_releases where status = 'active';
  select count(*) into v_names from public.catalog_dish_search_names where release_id = v_release;
  select count(*) into v_diff from (
    (select n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n where n.release_id = v_release
     except
     select t.name, t.food_type, array_agg(distinct t.venue_id order by t.venue_id)
     from public.catalog_raw_dish_cards t where t.release_id = v_release group by t.name, t.food_type)
    union all
    (select t.name, t.food_type, array_agg(distinct t.venue_id order by t.venue_id)
     from public.catalog_raw_dish_cards t where t.release_id = v_release group by t.name, t.food_type
     except
     select n.name, n.food_type, n.venue_ids from public.catalog_dish_search_names n where n.release_id = v_release)
  ) d;
  if v_diff <> 0 then
    raise exception 'per-name table differs from the dish cards of the active release in % rows', v_diff;
  end if;
  raise notice 'active release: % distinct dish names', v_names;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items;
select jsonb_array_length(public.catalog_raw_venues_page(p_query => 'chicken rice', p_lat => 1.3404, p_lng => 103.7090, p_sort => 'relevance', p_limit => 24)->'items') as stall_items_again;
\timing off
rollback;
\echo 'SPEED ROUND 8 SMOKE OK'
