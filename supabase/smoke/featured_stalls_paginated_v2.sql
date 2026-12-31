-- Smoke test for 20261226020000_featured_stalls_paginated_v2.sql (rolled back cleanly).
\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_bldg_id text := 'bld-smoke-feat-v2';
  v_sig_count integer;
  v_page1 text[];
  v_page2 text[];
  v_overlap integer;
begin
  select count(*)
  into v_sig_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'get_featured_stalls_nearby_v1';

  if v_sig_count <> 1 then
    raise exception 'Expected exactly 1 overload of get_featured_stalls_nearby_v1, found %', v_sig_count;
  end if;

  -- Synthetic 2-stall hub far from real data to guarantee deterministic disjoint paging
  insert into public.buildings (id, name, building_type, address, latitude, longitude, planning_area, is_closed_today)
  values (v_bldg_id, 'Smoke Paginated Hub', 'mall', '2 Smoke Way', 1.4700, 103.5200, 'Smoke Area', false);

  insert into public.venues (id, name, building_id, floor, latitude, longitude, planning_area, operating_status, operating_hours, is_open)
  values
    ('ven-smoke-pg-1', 'Smoke Page Stall 1', v_bldg_id, 'L1', 1.4700, 103.5200, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-pg-2', 'Smoke Page Stall 2', v_bldg_id, 'L1', 1.4700, 103.5200, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true);

  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-spg1-' || g, 'ven-smoke-pg-1', v_bldg_id, 'P1 Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/pg1/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, 85, true, false, array['lunch']
  from generate_series(1, 5) g;

  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-spg2-' || g, 'ven-smoke-pg-2', v_bldg_id, 'P2 Dish ' || g, 7.00,
    'https://cdn.example.com/smoke/pg2/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, 82, true, false, array['lunch']
  from generate_series(1, 5) g;

  -- Page 1 with limit 1
  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page1
  from public.get_featured_stalls_nearby_v1(1.4700, 103.5200, 3000, '{}'::text[], 1, 12, '{}'::text[]);

  if cardinality(v_page1) <> 1 then
    raise exception 'Expected 1 stall on page 1, got %', v_page1;
  end if;

  -- Page 2 excluding page 1
  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page2
  from public.get_featured_stalls_nearby_v1(1.4700, 103.5200, 12000, '{}'::text[], 1, 12, v_page1);

  if cardinality(v_page2) <> 1 then
    raise exception 'Expected 1 disjoint stall on page 2, got %', v_page2;
  end if;

  select count(*)
  into v_overlap
  from unnest(v_page1) a
  join unnest(v_page2) b on a = b;

  if v_overlap <> 0 then
    raise exception 'Expected disjoint pages, overlap=%', v_overlap;
  end if;

  -- Expanding radius up to 25,000 m succeeds without error
  perform 1
  from public.get_featured_stalls_nearby_v1(1.4700, 103.5200, 25000, '{}'::text[], 10, 12, '{}'::text[])
  limit 1;
end
$test$;

rollback;
