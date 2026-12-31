-- smoke: supabase/smoke/ingredient_dietary_evidence_schema.sql
-- Step 11A: Additive 16-field ingredient, allergen & dietary evidence schema on public.dishes.
-- Unverified ingredients and allergens remain NULL (automated classification never fabricates dietary safety).

ALTER TABLE public.dishes
  ADD COLUMN IF NOT EXISTS ingredients text[],
  ADD COLUMN IF NOT EXISTS allergens text[],
  ADD COLUMN IF NOT EXISTS dietary_evidence_source text,
  ADD COLUMN IF NOT EXISTS dietary_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS certification_status text,
  ADD COLUMN IF NOT EXISTS ingredient_confidence numeric(3,2),
  ADD COLUMN IF NOT EXISTS cooking_method text,
  ADD COLUMN IF NOT EXISTS portion_type text,
  ADD COLUMN IF NOT EXISTS ingredient_source_url text,
  ADD COLUMN IF NOT EXISTS ingredient_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS dietary_evidence_level text,
  ADD COLUMN IF NOT EXISTS certification_expiry_date date,
  ADD COLUMN IF NOT EXISTS certification_scope text,
  ADD COLUMN IF NOT EXISTS possible_cross_contact text[],
  ADD COLUMN IF NOT EXISTS classification_version text,
  ADD COLUMN IF NOT EXISTS manual_override boolean NOT NULL DEFAULT false;

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_certification_status_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_certification_status_check CHECK (
    certification_status IS NULL OR certification_status IN (
      'muis_halal',
      'self_declared_halal',
      'muslim_owned',
      'vegan_certified',
      'vegetarian_declared',
      'unverified',
      'none'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_ingredient_confidence_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_ingredient_confidence_check CHECK (
    ingredient_confidence IS NULL OR (ingredient_confidence >= 0 AND ingredient_confidence <= 1)
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_cooking_method_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_cooking_method_check CHECK (
    cooking_method IS NULL OR cooking_method IN (
      'fried',
      'grilled',
      'steamed',
      'soup',
      'stir_fry',
      'braised',
      'baked',
      'raw',
      'roasted',
      'mixed'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_portion_type_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_portion_type_check CHECK (
    portion_type IS NULL OR portion_type IN ('light', 'regular', 'sharing')
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_dietary_evidence_level_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_dietary_evidence_level_check CHECK (
    dietary_evidence_level IS NULL OR dietary_evidence_level IN (
      'certified',
      'verified',
      'declared',
      'inferred',
      'unknown'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_certification_scope_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_certification_scope_check CHECK (
    certification_scope IS NULL OR certification_scope IN ('outlet', 'brand', 'dish', 'unknown')
  );

CREATE INDEX IF NOT EXISTS idx_dishes_manual_override_v1
  ON public.dishes (id)
  WHERE manual_override = true;

-- Preserve manual_override rows from automated meal/dietary overwrites.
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

DROP TRIGGER IF EXISTS trg_dishes_preserve_manual_override_v1 ON public.dishes;
CREATE TRIGGER trg_dishes_preserve_manual_override_v1
  BEFORE UPDATE ON public.dishes
  FOR EACH ROW
  EXECUTE FUNCTION public.preserve_manual_dish_override_v1();
