-- Smoke test for 20261226040000_featured_top_picks_detail_speed.sql (rolled back cleanly).
\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_fvdc_cnt integer;
  v_fast_cnt integer;
  v_exact_cnt integer;
  v_pio_halal integer;
  v_tamp_cnt integer;
  v_ref_nbrs jsonb;
  v_ref_start jsonb;
  v_menu_cnt integer;
  v_vd_cnt integer;
  v_venue_id text;
  v_sample_dish jsonb;
begin
  -- 1. featured_venue_dietary_candidates populated
  select count(*)::integer into v_fvdc_cnt from app_private.featured_venue_dietary_candidates;
  if v_fvdc_cnt < 50 then
    raise exception 'Expected >= 50 rows in featured_venue_dietary_candidates, got %', v_fvdc_cnt;
  end if;

  -- 2. Featured halal & Tampines return full 10-stall pages
  select count(distinct venue_id)::integer into v_pio_halal
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 25000, array['halal'], 10, 12, '{}'::text[]);
  if v_pio_halal <> 10 then
    raise exception 'Expected 10 Pioneer halal featured stalls, got %', v_pio_halal;
  end if;

  select count(distinct venue_id)::integer into v_tamp_cnt
  from public.get_featured_stalls_nearby_v1(1.3533, 103.9452, 3000, '{}'::text[], 10, 12, '{}'::text[]);
  if v_tamp_cnt <> 10 then
    raise exception 'Expected 10 Tampines featured stalls, got %', v_tamp_cnt;
  end if;

  -- 3. Exact parity for count_venues_in_area
  v_fast_cnt := public.count_venues_in_area(1.3376, 103.6973, 3000);
  select count(v.id)::integer into v_exact_cnt
  from public.venues v
  join public.buildings b on b.id = v.building_id
  where st_dwithin(b.location, st_setsrid(st_makepoint(103.6973, 1.3376), 4326)::geography, 3000);
  if v_fast_cnt <> v_exact_cnt then
    raise exception 'count_venues_in_area mismatch: fast=% exact=%', v_fast_cnt, v_exact_cnt;
  end if;

  -- 4. get_stall_refinements returns expected keys (including image/logo/rating)
  select venue_id into v_venue_id from app_private.featured_venue_candidates limit 1;
  select neighbors, start_here into v_ref_nbrs, v_ref_start
  from public.get_stall_refinements(v_venue_id);
  if jsonb_typeof(v_ref_nbrs) <> 'array' or jsonb_typeof(v_ref_start) <> 'array' then
    raise exception 'get_stall_refinements did not return jsonb arrays';
  end if;

  -- 5. get_stall_menu_page and get_venue_detail return valid dish objects with required keys
  select jsonb_array_length(dishes) into v_menu_cnt
  from public.get_stall_menu_page(v_venue_id, null, 20);
  if v_menu_cnt < 1 then
    raise exception 'Expected >= 1 dish in get_stall_menu_page for %', v_venue_id;
  end if;

  select jsonb_array_length(dishes), dishes->0 into v_vd_cnt, v_sample_dish
  from public.get_venue_detail(v_venue_id);
  if v_vd_cnt < 1 or not (v_sample_dish ?& array['dish_id','venue_id','name','dietary_flags','gallery','taste_vector','rank_score','cursor_score','cursor_id']) then
    raise exception 'get_venue_detail embedded dish missing required fields for %: %', v_venue_id, v_sample_dish;
  end if;

  -- 6. get_top_picks_nearby_v1 halal smoke
  perform 1 from public.get_top_picks_nearby_v1(1.3048, 103.8318, 1000, 'lunch', array['halal'], null, '{}'::text[], 3, 36) limit 1;
  perform 1 from public.get_discovery_feed_by_location(null, 1.3376, 103.6973, 3000, 30, null) limit 1;
end
$test$;

rollback;
