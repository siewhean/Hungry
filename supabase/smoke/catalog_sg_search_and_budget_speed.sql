BEGIN;
SET LOCAL statement_timeout = '15s';
SET LOCAL request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}';
SET LOCAL role authenticated;

DO $$
DECLARE
  v_laksa jsonb;
  v_mala jsonb;
  v_budget jsonb;
  v_tp_halal integer;
BEGIN
  v_laksa := public.catalog_raw_dishes_page('laksa', null, null, null, '{}', '{}', null, false, 'relevance', null, null, 24);
  IF jsonb_array_length(v_laksa->'items') < 10 THEN
    RAISE EXCEPTION 'Expected >=10 SG-wide laksa items, got %', jsonb_array_length(v_laksa->'items');
  END IF;

  v_mala := public.catalog_raw_dishes_page('mala', null, null, null, '{}', '{halal}', null, false, 'relevance', null, null, 24);
  IF jsonb_array_length(v_mala->'items') < 1 THEN
    RAISE EXCEPTION 'Expected >=1 confirmed halal mala item, got %', jsonb_array_length(v_mala->'items');
  END IF;

  v_budget := public.catalog_raw_dishes_page(null, 1.3376, 103.6973, 3000, '{}', '{}', 8.0, false, 'nearby', null, null, 24);
  IF jsonb_array_length(v_budget->'items') < 24 THEN
    RAISE EXCEPTION 'Expected 24 budget <=$8 items near Pioneer, got %', jsonb_array_length(v_budget->'items');
  END IF;

  SELECT count(*) INTO v_tp_halal
  FROM public.get_top_picks_nearby_v1(1.3040, 103.8318, 1000, 'dinner', '{halal}', null, '{}', 3, 36);
  IF v_tp_halal < 1 THEN
    RAISE EXCEPTION 'Expected >=1 Orchard halal top pick, got %', v_tp_halal;
  END IF;
END;
$$;
ROLLBACK;
