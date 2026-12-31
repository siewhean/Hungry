-- Smoke test for 20261226030000_featured_venue_candidates_index.sql (rolled back cleanly).
\set ON_ERROR_STOP on
begin;

do $test$
declare
  v_bldg_id text := 'bld-smoke-fvc-v1';
  v_sig_count integer;
  v_has_anon boolean;
  v_has_auth boolean;
  v_has_srv boolean;
  v_fvc_count integer;
  v_syn_count integer;
  v_page1 text[];
  v_page2 text[];
  v_page3 text[];
  v_overlap integer;
begin
  -- 1. Single 7-arg overload with anon, authenticated, service_role execute grants
  select count(*)
  into v_sig_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'get_featured_stalls_nearby_v1';

  if v_sig_count <> 1 then
    raise exception 'Expected exactly 1 overload of get_featured_stalls_nearby_v1, found %', v_sig_count;
  end if;

  select
    has_function_privilege('anon', p.oid, 'EXECUTE'),
    has_function_privilege('authenticated', p.oid, 'EXECUTE'),
    has_function_privilege('service_role', p.oid, 'EXECUTE')
  into v_has_anon, v_has_auth, v_has_srv
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'get_featured_stalls_nearby_v1';

  if not (v_has_anon and v_has_auth and v_has_srv) then
    raise exception 'Missing execute grants: anon=%, authenticated=%, service_role=%',
      v_has_anon, v_has_auth, v_has_srv;
  end if;

  -- 2. Derived table populated with >= 1000 SG photo-rich venues
  select count(*)::integer into v_fvc_count from app_private.featured_venue_candidates;
  if v_fvc_count < 1000 then
    raise exception 'Expected >= 1000 rows in app_private.featured_venue_candidates, got %', v_fvc_count;
  end if;

  -- 3. Synthetic live trigger test (venue 1 has venue location, venue 2 inherits building location)
  insert into public.buildings (id, name, building_type, address, latitude, longitude, planning_area, is_closed_today)
  values (v_bldg_id, 'Smoke FVC Hub', 'mall', '3 Smoke Way', 1.4700, 103.5200, 'Smoke Area', false);

  insert into public.venues (id, name, building_id, floor, latitude, longitude, planning_area, operating_status, operating_hours, is_open)
  values
    ('ven-smoke-fvc-1', 'Smoke FVC Stall 1', v_bldg_id, 'L1', 1.4700, 103.5200, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-fvc-2', 'Smoke FVC Stall 2', v_bldg_id, 'L1', null, null, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true);

  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-sfvc1-' || g, 'ven-smoke-fvc-1', v_bldg_id, 'FVC1 Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/fvc1/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, 85, true, false, array['lunch']
  from generate_series(1, 5) g;

  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-sfvc2-' || g, 'ven-smoke-fvc-2', v_bldg_id, 'FVC2 Dish ' || g, 7.00,
    'https://cdn.example.com/smoke/fvc2/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, 82, true, false, array['lunch']
  from generate_series(1, 5) g;

  select count(*)::integer
  into v_syn_count
  from app_private.featured_venue_candidates
  where venue_id in ('ven-smoke-fvc-1', 'ven-smoke-fvc-2');

  if v_syn_count <> 2 then
    raise exception 'Expected both synthetic venues (incl. building-location-only) in featured_venue_candidates, got %', v_syn_count;
  end if;

  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page1
  from public.get_featured_stalls_nearby_v1(1.4700, 103.5200, 3000, '{}'::text[], 1, 12, '{}'::text[]);

  if cardinality(v_page1) <> 1 then
    raise exception 'Expected 1 synthetic stall on page 1, got %', v_page1;
  end if;

  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page2
  from public.get_featured_stalls_nearby_v1(1.4700, 103.5200, 12000, '{}'::text[], 1, 12, v_page1);

  if cardinality(v_page2) <> 1 then
    raise exception 'Expected 1 disjoint synthetic stall on page 2, got %', v_page2;
  end if;

  select count(*) into v_overlap from unnest(v_page1) a join unnest(v_page2) b on a = b;
  if v_overlap <> 0 then
    raise exception 'Expected 0 synthetic overlap, got %', v_overlap;
  end if;

  -- 4. Archiving 1 dish drops ven-smoke-fvc-1 to 4 photos -> immediately evicted by trigger
  update public.dishes set archived_at = now() where id = 'dsh-sfvc1-1';
  if exists (select 1 from app_private.featured_venue_candidates where venue_id = 'ven-smoke-fvc-1') then
    raise exception 'Expected ven-smoke-fvc-1 to be removed after dropping to 4 photos';
  end if;

  -- 5. Real Pioneer 3-page pagination check (3 km -> 3 km -> 25 km, 10 stalls each, 0 overlap)
  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page1
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, '{}'::text[], 10, 12, '{}'::text[]);

  if cardinality(v_page1) <> 10 then
    raise exception 'Expected 10 Pioneer stalls on page 1, got %', cardinality(v_page1);
  end if;

  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page2
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, '{}'::text[], 10, 12, v_page1);

  if cardinality(v_page2) <> 10 then
    raise exception 'Expected 10 Pioneer stalls on page 2, got %', cardinality(v_page2);
  end if;

  select count(*) into v_overlap from unnest(v_page1) a join unnest(v_page2) b on a = b;
  if v_overlap <> 0 then
    raise exception 'Expected 0 overlap between Pioneer P1 and P2, got %', v_overlap;
  end if;

  select coalesce(array_agg(distinct venue_id), '{}'::text[])
  into v_page3
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 25000, '{}'::text[], 10, 12, v_page1 || v_page2);

  if cardinality(v_page3) <> 10 then
    raise exception 'Expected 10 Pioneer stalls on page 3 (25 km), got %', cardinality(v_page3);
  end if;

  select count(*) into v_overlap from unnest(v_page1 || v_page2) a join unnest(v_page3) b on a = b;
  if v_overlap <> 0 then
    raise exception 'Expected 0 overlap between Pioneer P1+P2 and P3, got %', v_overlap;
  end if;
end
$test$;

rollback;
