-- Smoke test for 20261225060000_home_catalog_evidence_and_recall.sql (rolled back cleanly).
\set ON_ERROR_STOP on
begin;

create temporary table home_meal_probe on commit drop as
  select id, food_type, food_category, meal_slots, is_standalone_meal,
         is_sharing_bundle, meal_classification_source, meal_classification_confidence
  from public.catalog_raw_dish_cards with no data;
alter table home_meal_probe alter column is_sharing_bundle set default false;
create trigger probe_fill before insert on home_meal_probe
  for each row execute function public.catalog_raw_dish_cards_fill_food_type();

do $test$
declare
  copied boolean;
  photo_count integer;
  invalid_count integer;
  has_live_media boolean;
  orchard_supply integer;
  orchard_rpc integer;
  jp_supply integer;
  jp_rpc integer;
  over_radius integer;
  recall_hit integer;
  gal_invalid integer;
  v_bldg_id text := 'bld-smoke-060000';
  v_halal_id uuid;
  v_cnt integer;
begin
  -- Isolated remote test hub & synthetic fixtures (rolled back at end)
  insert into public.buildings (id, name, building_type, address, latitude, longitude, planning_area, is_closed_today)
  values (
    v_bldg_id,
    'Smoke Test Hub',
    'mall',
    '1 Smoke Way',
    1.4500,
    103.5000,
    'Smoke Area',
    false
  );

  insert into public.venues (id, name, building_id, floor, latitude, longitude, planning_area, operating_status, operating_hours, is_open)
  values
    ('ven-smoke-5prim', 'Smoke 5 Primary', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-5gal', 'Smoke 5 Gallery', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-mix', 'Smoke 3+3 Mixed', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-dup', 'Smoke Duplicate Hash', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-ai', 'Smoke AI Excluded', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-rej', 'Smoke Hero Rejected', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-diet', 'Smoke Dietary Drop', v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 21:00', true),
    ('ven-smoke-recall-850m', 'Smoke 850m Halal Stall', v_bldg_id, 'L1', 1.4576, 103.5000, 'Smoke Area', 'open_permanently', '09:00 - 22:00', true);

  -- 1. Sharing-flag trigger preservation (deterministic synthetic dish)
  insert into public.dishes (id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status, is_standalone_meal, is_sharing_bundle, meal_slots)
  values ('dsh-smoke-share', 'ven-smoke-5prim', v_bldg_id, 'Smoke Sharing Platter', 28.00, true, 'operator_owned', false, true, array['dinner']);

  insert into home_meal_probe (id)
  values ('dsh-smoke-share')
  returning is_sharing_bundle into copied;
  if copied is not true then
    raise exception 'Expected a sharing dish fixture and a preserved sharing flag';
  end if;

  -- 2. Synthetic 7-case Featured fixtures + non-inherited gallery metadata check
  -- Case (i): 5 primary genuine images -> passes
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-s5p-' || g, 'ven-smoke-5prim', v_bldg_id, 'Primary Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/5p/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, 80, true, false, array['lunch']
  from generate_series(1, 5) g;

  -- Case (ii): 5 gallery-only images across 5 dishes (dsh-s5g-1 also carries a rejected parent URL/hash/sha to prove non-inheritance)
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, perceptual_hash, image_sha256, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-s5g-' || g, 'ven-smoke-5gal', v_bldg_id, 'Gallery Dish ' || g, 6.00,
    case when g = 1 then 'https://cdn.example.com/smoke/5g/rejected-parent.jpg' else null end,
    false, 'unverified', true, 'operator_owned',
    case when g = 1 then false else null end,
    case when g = 1 then 12 else null end,
    case when g = 1 then 'ffffffffffffffff' else null end,
    case when g = 1 then 'parent-sha-should-not-leak' else null end,
    true, false, array['lunch']
  from generate_series(1, 5) g;
  insert into public.dish_images (dish_id, url, sort_order, media_approved_for_display, media_rights_status, hero_eligible, image_quality_score, perceptual_hash)
  select
    'dsh-s5g-' || g, 'https://cdn.example.com/smoke/5g/' || g || '.jpg', 1, true, 'brand_official', true, 82,
    case when g = 1 then '1111111111111111' else '222222222222222' || g end
  from generate_series(1, 5) g;

  -- Case (iii): 3 primary + 3 gallery -> passes
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, image_quality_score, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-smx-' || g, 'ven-smoke-mix', v_bldg_id, 'Mix Dish ' || g, 6.00,
    case when g <= 3 then 'https://cdn.example.com/smoke/mix/p' || g || '.jpg' else null end,
    g <= 3, case when g <= 3 then 'brand_official' else 'unverified' end, true, 'operator_owned', true, 80, true, false, array['lunch']
  from generate_series(1, 6) g;
  insert into public.dish_images (dish_id, url, sort_order, media_approved_for_display, media_rights_status, hero_eligible, image_quality_score)
  select
    'dsh-smx-' || g, 'https://cdn.example.com/smoke/mix/g' || g || '.jpg', 1, true, 'brand_official', true, 85
  from generate_series(4, 6) g;

  -- Case (iv): 5 distinct URLs sharing 2 perceptual hashes -> excluded
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, perceptual_hash, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-sdup-' || g, 'ven-smoke-dup', v_bldg_id, 'Dup Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/dup/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true,
    case when g <= 4 then '0000000000000001' else '0000000000000002' end, true, false, array['lunch']
  from generate_series(1, 5) g;

  -- Case (v): 4 brand_official + 2 ai_illustrative -> excluded
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-sai-' || g, 'ven-smoke-ai', v_bldg_id, 'AI Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/ai/' || g || '.jpg', true,
    case when g <= 4 then 'brand_official' else 'ai_illustrative' end,
    true, 'operator_owned', true, true, false, array['lunch']
  from generate_series(1, 6) g;

  -- Case (vi): 4 eligible + 2 hero_eligible = false -> excluded
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-srej-' || g, 'ven-smoke-rej', v_bldg_id, 'Rej Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/rej/' || g || '.jpg', true, 'brand_official', true, 'operator_owned',
    (g <= 4), true, false, array['lunch']
  from generate_series(1, 6) g;

  -- Case (vii): 5 dishes, only 4 halal -> excluded when filtering ['halal']
  insert into public.dishes (id, venue_id, building_id, name, price, image_url, media_approved_for_display, media_rights_status, menu_approved_for_display, menu_rights_status, hero_eligible, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-sdiet-' || g, 'ven-smoke-diet', v_bldg_id, 'Diet Dish ' || g, 6.00,
    'https://cdn.example.com/smoke/diet/' || g || '.jpg', true, 'brand_official', true, 'operator_owned', true, true, false, array['lunch']
  from generate_series(1, 5) g;

  select id into v_halal_id from public.dietary_flags where slug = 'halal' limit 1;
  if v_halal_id is not null then
    insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
    select 'dsh-sdiet-' || g, v_halal_id from generate_series(1, 4) g;
  end if;

  select count(distinct f.venue_id) into v_cnt
  from public.get_featured_stalls_nearby_v1(1.4500, 103.5000, 1000, '{}', 12, 12) f
  where f.venue_id in ('ven-smoke-5prim', 'ven-smoke-5gal', 'ven-smoke-mix');
  if v_cnt <> 3 then
    raise exception 'Expected all 3 passing Featured fixtures (5prim, 5gal, mix), got %', v_cnt;
  end if;

  -- Verify gallery row did not inherit parent metadata and exposes operating_hours/is_open
  select count(*) into gal_invalid
  from public.get_featured_stalls_nearby_v1(1.4500, 103.5000, 1000, '{}', 12, 12) f
  where f.dish_id = 'dsh-s5g-1'
    and (
      f.image_sha256 is not null
      or f.image_quality_score <> 82
      or f.perceptual_hash <> '1111111111111111'
      or f.operating_hours <> '09:00 - 21:00'
      or f.is_open is distinct from true
    );
  if gal_invalid <> 0 then
    raise exception 'Expected gallery dish dsh-s5g-1 to preserve its own metadata and venue hours';
  end if;

  select count(distinct f.venue_id) into v_cnt
  from public.get_featured_stalls_nearby_v1(1.4500, 103.5000, 1000, '{}', 12, 12) f
  where f.venue_id in ('ven-smoke-dup', 'ven-smoke-ai', 'ven-smoke-rej');
  if v_cnt <> 0 then
    raise exception 'Expected dup/ai/rej Featured fixtures to be excluded, got %', v_cnt;
  end if;

  if v_halal_id is not null then
    select count(distinct f.venue_id) into v_cnt
    from public.get_featured_stalls_nearby_v1(1.4500, 103.5000, 1000, array['halal'], 12, 12) f
    where f.venue_id = 'ven-smoke-diet';
    if v_cnt <> 0 then
      raise exception 'Expected ven-smoke-diet (<5 halal photos) to be excluded under halal filter';
    end if;
  end if;

  -- 3. Live Pioneer Featured evidence & non-inherited metadata check
  select exists (select 1 from public.dishes where media_approved_for_display = true offset 99) into has_live_media;
  select count(*), count(*) filter (
    where f.media_rights_status = 'ai_illustrative'
      or f.stall_photo_count < 5
      or (f.image_url is distinct from trim(d.image_url) and f.image_sha256 is not null)
      or (f.image_url is distinct from trim(d.image_url) and not exists (
        select 1 from public.dish_images di
        where di.dish_id = f.dish_id and trim(di.url) = f.image_url
          and di.perceptual_hash is not distinct from f.perceptual_hash
          and di.image_quality_score is not distinct from f.image_quality_score
          and di.hero_eligible is not distinct from f.hero_eligible
      ))
  ) into photo_count, invalid_count
  from public.get_featured_stalls_nearby_v1(1.3376, 103.6973, 3000, '{}', 8, 12) f
  join public.dishes d on d.id = f.dish_id;
  if invalid_count <> 0 then
    raise exception 'Expected 0 invalid Pioneer Featured rows, got %', invalid_count;
  end if;
  if has_live_media and photo_count < 5 then
    raise exception 'Expected populated Pioneer Featured fixtures on live catalog, got % rows', photo_count;
  end if;

  -- 4. Synthetic Top Picks 1 km recall check (70 closer non-matching venues + 1 matching venue at ~850 m)
  insert into public.venues (id, name, building_id, floor, latitude, longitude, planning_area, operating_status, is_open)
  select
    'ven-smoke-close-' || g, 'Smoke Closer Non-Match ' || g, v_bldg_id, 'L1', 1.4500, 103.5000, 'Smoke Area', 'open_permanently', true
  from generate_series(1, 70) g;

  insert into public.dishes (id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status, is_standalone_meal, is_sharing_bundle, meal_slots)
  select
    'dsh-smoke-close-' || g, 'ven-smoke-close-' || g, v_bldg_id, 'Iced Drink ' || g, 2.50,
    true, 'operator_owned', false, false, array[]::text[]
  from generate_series(1, 70) g;

  insert into public.dishes (id, venue_id, building_id, name, price, menu_approved_for_display, menu_rights_status, is_standalone_meal, is_sharing_bundle, meal_slots)
  values (
    'dsh-smoke-recall-850m', 'ven-smoke-recall-850m', v_bldg_id, 'Smoke Ayam Penyet Set', 6.50,
    true, 'operator_owned', true, false, array['lunch', 'dinner']
  );

  if v_halal_id is not null then
    insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
    values ('dsh-smoke-recall-850m', v_halal_id);

    select count(*), count(*) filter (where r.distance_meters > 1080)
    into recall_hit, over_radius
    from public.get_top_picks_nearby_v1(1.4500, 103.5000, 1000, 'dinner', array['halal'], null, '{}', 3, 36) r
    where r.dish_id = 'dsh-smoke-recall-850m';

    if over_radius <> 0 or recall_hit <> 1 then
      raise exception 'Expected Top Picks to recall 850m halal dish past 70 closer non-matching venues (hit=%, over=%)', recall_hit, over_radius;
    end if;
  end if;

  -- 5. Live Orchard vegetarian dinner & Jurong Point halal supper recall checks
  select count(*) into orchard_supply
  from public.venues v
  join public.buildings b on b.id = v.building_id
  join public.dishes d on d.venue_id = v.id
  where st_dwithin(coalesce(v.location, b.location), st_setsrid(st_makepoint(103.839, 1.3005), 4326)::geography, 1000)
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not b.is_closed_today
    and d.archived_at is null and not d.merchant_draft and d.price > 0
    and d.is_standalone_meal = true and not coalesce(d.is_sharing_bundle, false)
    and 'dinner' = any(coalesce(d.meal_slots, '{}'::text[]))
    and exists (
      select 1 from public.dish_dietary_flags ddf
      join public.dietary_flags df on df.id = ddf.dietary_flag_id
      where ddf.dish_id = d.id and df.slug = 'vegetarian'
    );

  select count(*), count(*) filter (where r.distance_meters > 1080)
  into orchard_rpc, over_radius
  from public.get_top_picks_nearby_v1(1.3005, 103.839, 1000, 'dinner', array['vegetarian'], null, '{}', 3, 36) r;

  if over_radius <> 0 then
    raise exception 'Top Picks returned % rows beyond 1080 m retrieval margin at Orchard', over_radius;
  end if;
  if orchard_supply > 0 and orchard_rpc = 0 then
    raise exception 'Orchard vegetarian dinner has % eligible dishes within 1 km but RPC returned 0', orchard_supply;
  end if;

  select count(*) into jp_supply
  from public.venues v
  join public.buildings b on b.id = v.building_id
  join public.dishes d on d.venue_id = v.id
  where st_dwithin(coalesce(v.location, b.location), st_setsrid(st_makepoint(103.7067, 1.3396), 4326)::geography, 1000)
    and coalesce(v.operating_status, 'open_permanently') = 'open_permanently'
    and not b.is_closed_today
    and d.archived_at is null and not d.merchant_draft and d.price > 0
    and d.is_standalone_meal = true and not coalesce(d.is_sharing_bundle, false)
    and 'supper' = any(coalesce(d.meal_slots, '{}'::text[]))
    and exists (
      select 1 from public.dish_dietary_flags ddf
      join public.dietary_flags df on df.id = ddf.dietary_flag_id
      where ddf.dish_id = d.id and df.slug = 'halal'
    );

  select count(*) into jp_rpc
  from public.get_top_picks_nearby_v1(1.3396, 103.7067, 1000, 'supper', array['halal'], null, '{}', 3, 36) r;

  if jp_supply > 0 and jp_rpc = 0 then
    raise exception 'Jurong Point halal supper has % eligible dishes within 1 km but RPC returned 0', jp_supply;
  end if;
end;
$test$;

rollback;
