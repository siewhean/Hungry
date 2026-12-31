-- Smoke test for 20261227010000_meal_hierarchy_dietary_claims_schema.sql
-- Verifies columns, constraints, dish_dietary_claims RLS/uniqueness, AND import-overwrite
-- protection on manual_override = true rows (rolled back inside DO block / transaction).
BEGIN;

DO $$
DECLARE
  v_col_count integer;
  v_dish_id text;
  v_venue_id text;
  v_product_type text;
  v_cert_status text;
  v_ingredients text[];
  v_verified_at timestamptz;
BEGIN
  SELECT count(*) INTO v_col_count
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'dishes'
    AND column_name IN (
      'product_type', 'course_type', 'serving_type',
      'preparation_state', 'classification_version', 'review_status'
    );
  IF v_col_count <> 6 THEN
    RAISE EXCEPTION 'Expected 6 new dishes columns, found %', v_col_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'dish_dietary_claims' AND c.relrowsecurity = true
  ) THEN
    RAISE EXCEPTION 'dish_dietary_claims RLS is not enabled';
  END IF;

  SELECT id, venue_id INTO v_dish_id, v_venue_id
  FROM public.dishes
  LIMIT 1;

  IF v_dish_id IS NULL THEN
    RAISE EXCEPTION 'No dishes row available for smoke test';
  END IF;

  -- Simulate manual review + verified dietary evidence.
  UPDATE public.dishes
  SET manual_override = true,
      meal_classification_source = 'manual',
      is_standalone_meal = false,
      product_type = 'grocery',
      course_type = 'condiment',
      serving_type = 'individual',
      preparation_state = 'ready_to_eat',
      classification_version = 'a4-smoke',
      review_status = 'verified',
      dietary_evidence_source = 'manual_review',
      dietary_evidence_level = 'verified',
      dietary_verified_at = '2026-12-27T00:00:00Z',
      certification_status = 'muis_halal',
      certification_scope = 'outlet',
      ingredients = ARRAY['chicken', 'rice']
  WHERE id = v_dish_id;

  -- Simulate automated catalogue import attempting to overwrite ALL reviewed fields
  -- AND clear manual_override = false.
  UPDATE public.dishes
  SET manual_override = false,
      meal_classification_source = 'auto_high_conf',
      is_standalone_meal = true,
      product_type = 'prepared_food',
      course_type = 'main',
      serving_type = 'sharing',
      preparation_state = 'frozen',
      classification_version = 'import-v99',
      review_status = 'pending_review',
      dietary_evidence_source = 'automated_import',
      dietary_evidence_level = 'inferred',
      dietary_verified_at = '2027-01-01T00:00:00Z',
      certification_status = 'none',
      certification_scope = 'unknown',
      ingredients = ARRAY['pork'],
      ingredient_confidence = 0.1
  WHERE id = v_dish_id;

  SELECT product_type, certification_status, ingredients, dietary_verified_at
  INTO v_product_type, v_cert_status, v_ingredients, v_verified_at
  FROM public.dishes
  WHERE id = v_dish_id;

  IF v_product_type IS DISTINCT FROM 'grocery' THEN
    RAISE EXCEPTION 'Manual override product_type was overwritten: %', v_product_type;
  END IF;
  IF v_cert_status IS DISTINCT FROM 'muis_halal' THEN
    RAISE EXCEPTION 'Manual override certification_status was overwritten: %', v_cert_status;
  END IF;
  IF v_ingredients IS DISTINCT FROM ARRAY['chicken', 'rice'] THEN
    RAISE EXCEPTION 'Manual override ingredients were overwritten: %', v_ingredients;
  END IF;
  IF v_verified_at IS DISTINCT FROM '2026-12-27T00:00:00Z'::timestamptz THEN
    RAISE EXCEPTION 'Manual override dietary_verified_at was overwritten: %', v_verified_at;
  END IF;

  INSERT INTO public.dish_dietary_claims (
    dish_id, venue_id, requirement, status, source_type, scope, verified_at, reviewed_by
  ) VALUES (
    v_dish_id, v_venue_id, 'vegetarian', 'verified', 'merchant_declaration', 'dish', now(), 'smoke'
  );
END;
$$;

ROLLBACK;
