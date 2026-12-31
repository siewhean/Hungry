-- Smoke test for 20261226050000_catalog_search_and_suggest_speed.sql (rolled back cleanly).
\set ON_ERROR_STOP on
begin;

set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
set local request.jwt.claim.role = 'authenticated';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
set local role authenticated;

do $test$
declare
  v_cnt integer;
  v_res jsonb;
  v_item jsonb;
begin
  -- 1. Suggest prefix + typo fallback
  v_res := public.catalog_suggest('chi', 8);
  if jsonb_array_length(v_res) < 1 then
    raise exception 'catalog_suggest(chi) returned empty';
  end if;
  v_res := public.catalog_suggest('laska', 8);
  if jsonb_array_length(v_res) < 1 then
    raise exception 'catalog_suggest(laska) typo fallback returned empty';
  end if;

  -- 2. First letter search
  v_res := public.catalog_first_letter_search('ch', array[5,7,4,6,5,7]::float8[], '{}'::text[], 1.3376, 103.6973, 24, 10, null);
  if jsonb_array_length(v_res->'dishes') < 1 then
    raise exception 'catalog_first_letter_search(ch) returned empty dishes';
  end if;

  -- 3. Dish text search (local + SG-wide + typo fallback + inline taste_vector)
  v_res := public.catalog_raw_dishes_page('chicken rice', 1.3376, 103.6973, 5000, '{}'::text[], '{}'::text[], null, false, 'relevance', null, null, 24, null, '{}'::text[], '{}'::text[], null);
  v_cnt := jsonb_array_length(v_res->'items');
  if v_cnt < 1 then
    raise exception 'catalog_raw_dishes_page(chicken rice 5km) returned empty';
  end if;
  v_item := v_res->'items'->0;
  if not (v_item ? 'taste_vector') then
    raise notice 'First chicken rice item has no taste_vector row (id=%)', v_item->>'id';
  end if;

  v_res := public.catalog_raw_dishes_page('laska', 1.3376, 103.6973, null, '{}'::text[], '{}'::text[], null, false, 'relevance', null, null, 24, null, '{}'::text[], '{}'::text[], null);
  if jsonb_array_length(v_res->'items') < 1 then
    raise exception 'catalog_raw_dishes_page(laska typo fallback) returned empty';
  end if;

  -- 4. Home browse venue-first KNN (Budget + Hawker)
  v_res := public.catalog_raw_dishes_page(null, 1.3376, 103.6973, 3000, '{}'::text[], '{}'::text[], 8.0, false, 'nearby', null, null, 20, null, '{}'::text[], '{}'::text[], null);
  if jsonb_array_length(v_res->'items') < 10 then
    raise exception 'catalog_raw_dishes_page(budget <=8) expected >=10 items, got %', jsonb_array_length(v_res->'items');
  end if;

  v_res := public.catalog_raw_dishes_page(null, 1.3376, 103.6973, 3000, '{}'::text[], '{}'::text[], null, false, 'nearby', null, null, 20, null, array['hawker_centre','coffeeshop'], '{}'::text[], null);
  if jsonb_array_length(v_res->'items') < 10 then
    raise exception 'catalog_raw_dishes_page(hawker) expected >=10 items, got %', jsonb_array_length(v_res->'items');
  end if;

  -- 5. Venues search + nearby browse
  v_res := public.catalog_raw_venues_page('chicken rice', 1.3376, 103.6973, 5000, '{}'::text[], '{}'::text[], null, false, 'relevance', null, null, 20, '{}'::text[], '{}'::text[], null);
  if jsonb_array_length(v_res->'items') < 1 then
    raise exception 'catalog_raw_venues_page(chicken rice 5km) returned empty';
  end if;

  v_res := public.catalog_raw_venues_page(null, 1.3376, 103.6973, 3000, '{}'::text[], '{}'::text[], null, false, 'nearby', null, null, 20, '{}'::text[], '{}'::text[], null);
  if jsonb_array_length(v_res->'items') < 10 then
    raise exception 'catalog_raw_venues_page(nearby 3km) expected >=10 items, got %', jsonb_array_length(v_res->'items');
  end if;
end
$test$;

rollback;
