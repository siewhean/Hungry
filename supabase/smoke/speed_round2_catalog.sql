-- Smoke for 20261216232000_speed_round2_catalog: the bound is in place and "Nearest" still answers.
\set ON_ERROR_STOP on
do $$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure);
begin
  if position('v_near_bound' in v_def) = 0 then raise exception 'nearest bound missing'; end if;
  if to_regclass('public.catalog_raw_dish_cards_release_location_gist') is null then raise exception 'dish location index missing'; end if;
  if to_regclass('public.catalog_raw_venue_cards_release_location_gist') is null then raise exception 'stall location index missing'; end if;
end $$;
begin;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
\timing on
select jsonb_array_length(public.catalog_raw_dishes_page(p_lat => 1.3404, p_lng => 103.7090, p_sort => 'nearby', p_limit => 24)->'items') as nearest_items;
\timing off
rollback;
\echo 'SPEED ROUND 2 SMOKE OK'
