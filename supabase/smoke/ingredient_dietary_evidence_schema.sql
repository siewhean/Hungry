-- Smoke test for 20261226010000_ingredient_dietary_evidence_schema.sql
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  v_col_count int;
  v_bldg_id text := '__smoke_ing_bldg__';
  v_venue_id text := '__smoke_ing_venue__';
  v_dish_id text := '__smoke_ing_dish__';
  v_err_caught boolean := false;
  v_ingredients text[];
  v_allergens text[];
  v_manual boolean;
BEGIN
  SELECT count(*) INTO v_col_count
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'dishes'
    AND column_name IN (
      'ingredients','allergens','dietary_evidence_source','dietary_verified_at',
      'certification_status','ingredient_confidence','cooking_method','portion_type',
      'ingredient_source_url','ingredient_verified_at','dietary_evidence_level',
      'certification_expiry_date','certification_scope','possible_cross_contact',
      'classification_version','manual_override'
    );
  IF v_col_count <> 16 THEN
    RAISE EXCEPTION 'Expected 16 new columns on public.dishes, found %', v_col_count;
  END IF;

  INSERT INTO public.buildings (id, name, building_type, address, latitude, longitude, planning_area, is_closed_today)
  VALUES (v_bldg_id, 'Smoke Ing Bldg', 'mall', '1 Pioneer Rd', 1.3376, 103.6973, 'Pioneer', false)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.venues (id, name, building_id, floor, latitude, longitude, planning_area)
  VALUES (v_venue_id, 'Smoke Ing Venue', v_bldg_id, 'L1', 1.3376, 103.6973, 'Pioneer')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.dishes (id, venue_id, building_id, name, price)
  VALUES (v_dish_id, v_venue_id, v_bldg_id, 'Smoke Chicken Rice', 5.50)
  ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name;

  SELECT ingredients, allergens, manual_override
  INTO v_ingredients, v_allergens, v_manual
  FROM public.dishes WHERE id = v_dish_id;

  IF v_ingredients IS NOT NULL OR v_allergens IS NOT NULL OR v_manual IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Unexpected defaults: ingredients=%, allergens=%, manual=%', v_ingredients, v_allergens, v_manual;
  END IF;

  BEGIN
    UPDATE public.dishes SET cooking_method = 'invalid_method' WHERE id = v_dish_id;
  EXCEPTION WHEN check_violation THEN
    v_err_caught := true;
  END;
  IF NOT v_err_caught THEN
    RAISE EXCEPTION 'Expected check_violation for invalid cooking_method';
  END IF;
END $$;

ROLLBACK;
