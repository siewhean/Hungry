-- down-loses-data: drops only the new dish_dietary_claims table and newly added classification columns introduced by 20261227010000
-- Rollback for 20261227010000_meal_hierarchy_dietary_claims_schema.sql
-- Restores original preserve_manual_dish_override_v1() verbatim and removes added schema.

CREATE OR REPLACE FUNCTION public.preserve_manual_dish_override_v1()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.manual_override = true AND NEW.manual_override = true THEN
    IF NEW.meal_classification_source IS DISTINCT FROM 'manual' THEN
      NEW.meal_slots := OLD.meal_slots;
      NEW.is_standalone_meal := OLD.is_standalone_meal;
      NEW.is_sharing_bundle := OLD.is_sharing_bundle;
      NEW.meal_classification_source := OLD.meal_classification_source;
      NEW.meal_classification_confidence := OLD.meal_classification_confidence;
    END IF;
    IF NEW.dietary_verified_at IS NULL AND OLD.dietary_verified_at IS NOT NULL THEN
      NEW.dietary_status := OLD.dietary_status;
      NEW.dietary_evidence_source := OLD.dietary_evidence_source;
      NEW.dietary_verified_at := OLD.dietary_verified_at;
      NEW.dietary_evidence_level := OLD.dietary_evidence_level;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TABLE IF EXISTS public.dish_dietary_claims;

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_meal_classification_source_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_meal_classification_source_check CHECK (
    meal_classification_source IS NULL OR meal_classification_source IN (
      'manual', 'catalog_verified', 'auto_high_conf', 'heuristic'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_review_status_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_preparation_state_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_serving_type_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_course_type_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_product_type_check;

ALTER TABLE public.dishes
  DROP COLUMN IF EXISTS review_status,
  DROP COLUMN IF EXISTS preparation_state,
  DROP COLUMN IF EXISTS serving_type,
  DROP COLUMN IF EXISTS course_type,
  DROP COLUMN IF EXISTS product_type;
