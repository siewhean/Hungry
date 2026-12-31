-- Smoke test for 20261227020000_home_rpcs_evidence_projection.sql
BEGIN;

DO $$
DECLARE
  v_overloads integer;
  v_cols integer;
  v_dish_id text;
  v_lat double precision;
  v_lng double precision;
BEGIN
  SELECT count(*) INTO v_overloads
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'get_top_picks_nearby_v1';

  IF v_overloads <> 1 THEN
    RAISE EXCEPTION 'Expected 1 overload of get_top_picks_nearby_v1, found %', v_overloads;
  END IF;

  IF NOT has_function_privilege(
    'authenticated',
    'public.get_top_picks_nearby_v1(double precision, double precision, integer, text, text[], numeric, text[], integer, integer)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated lacks EXECUTE privilege on get_top_picks_nearby_v1';
  END IF;

  SELECT count(*) INTO v_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'dishes' AND column_name = 'product_type';
  IF v_cols <> 1 THEN
    RAISE EXCEPTION 'Migration A column product_type missing';
  END IF;

  -- Confirm a review_status = 'rejected' or product_type = 'grocery' dish is excluded.
  SELECT d.id, coalesce(k.latitude, b.latitude), coalesce(k.longitude, b.longitude)
  INTO v_dish_id, v_lat, v_lng
  FROM public.dishes d
  JOIN public.venues k ON k.id = d.venue_id
  JOIN public.buildings b ON b.id = k.building_id
  WHERE coalesce(k.latitude, b.latitude) IS NOT NULL
    AND d.archived_at IS NULL
    AND NOT d.merchant_draft
    AND d.price > 0
  LIMIT 1;

  IF v_dish_id IS NOT NULL THEN
    UPDATE public.dishes
    SET product_type = 'grocery', review_status = 'rejected', is_standalone_meal = true, meal_slots = ARRAY['lunch']
    WHERE id = v_dish_id;

    IF EXISTS (
      SELECT 1 FROM public.get_top_picks_nearby_v1(v_lat, v_lng, 1000, 'lunch', '{}', null, '{}', 5, 60) r
      WHERE r.dish_id = v_dish_id
    ) THEN
      RAISE EXCEPTION 'Rejected grocery dish % leaked into get_top_picks_nearby_v1', v_dish_id;
    END IF;
  END IF;
END;
$$;

ROLLBACK;
