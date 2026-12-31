-- smoke: supabase/smoke/meal_hierarchy_dietary_claims_schema.sql
-- Migration A (Phase A4): Meal classification hierarchy columns, auditable per-claim
-- dietary evidence table, and expanded manual-override protection trigger.
-- Wrapped in a single transaction by the migration runner (no BEGIN/COMMIT here).

ALTER TABLE public.dishes
  ADD COLUMN IF NOT EXISTS product_type text,
  ADD COLUMN IF NOT EXISTS course_type text,
  ADD COLUMN IF NOT EXISTS serving_type text,
  ADD COLUMN IF NOT EXISTS preparation_state text,
  ADD COLUMN IF NOT EXISTS classification_version text,
  ADD COLUMN IF NOT EXISTS review_status text;

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_product_type_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_product_type_check CHECK (
    product_type IS NULL OR product_type IN (
      'prepared_food', 'beverage', 'grocery', 'merchandise', 'ingredient', 'add_on', 'unknown'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_course_type_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_course_type_check CHECK (
    course_type IS NULL OR course_type IN ('main', 'side', 'snack', 'dessert', 'condiment')
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_serving_type_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_serving_type_check CHECK (
    serving_type IS NULL OR serving_type IN ('individual', 'sharing', 'family', 'catering')
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_preparation_state_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_preparation_state_check CHECK (
    preparation_state IS NULL OR preparation_state IN (
      'ready_to_eat', 'frozen', 'raw', 'requires_preparation'
    )
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_review_status_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_review_status_check CHECK (
    review_status IS NULL OR review_status IN ('verified', 'pending_review', 'rejected')
  );

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_meal_classification_source_check;
ALTER TABLE public.dishes
  ADD CONSTRAINT dishes_meal_classification_source_check CHECK (
    meal_classification_source IS NULL OR meal_classification_source IN (
      'manual', 'merchant', 'catalog_verified', 'auto_high_conf', 'heuristic'
    )
  );

CREATE TABLE IF NOT EXISTS public.dish_dietary_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dish_id text NOT NULL REFERENCES public.dishes(id) ON DELETE CASCADE,
  venue_id text NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  requirement text NOT NULL,
  status text NOT NULL CHECK (status IN ('verified', 'contradicted', 'expired', 'unknown')),
  source_type text NOT NULL CHECK (source_type IN (
    'merchant_declaration', 'certification', 'ingredient_source', 'manual_review', 'catalog_tag'
  )),
  source_reference text,
  scope text CHECK (scope IS NULL OR scope IN ('dish', 'outlet', 'brand', 'unknown')),
  verified_at timestamptz,
  expires_at timestamptz,
  reviewed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dish_dietary_claims_dish_requirement_key UNIQUE (dish_id, requirement)
);

CREATE INDEX IF NOT EXISTS idx_dish_dietary_claims_dish_id
  ON public.dish_dietary_claims (dish_id);

CREATE INDEX IF NOT EXISTS idx_dish_dietary_claims_venue_requirement
  ON public.dish_dietary_claims (venue_id, requirement);

ALTER TABLE public.dish_dietary_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dish_dietary_claims_public_read ON public.dish_dietary_claims;
CREATE POLICY dish_dietary_claims_public_read
  ON public.dish_dietary_claims
  FOR SELECT
  TO anon, authenticated
  USING (true);

GRANT SELECT ON public.dish_dietary_claims TO anon, authenticated;
GRANT ALL ON public.dish_dietary_claims TO service_role;

-- Expand manual_override protection to ALL reviewed classification and dietary evidence fields.
-- Protects OLD.manual_override = true even if an automated import tries to clear manual_override.
CREATE OR REPLACE FUNCTION public.preserve_manual_dish_override_v1()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.manual_override = true THEN
    IF NEW.meal_classification_source IS DISTINCT FROM 'manual' THEN
      NEW.manual_override := true;
      NEW.meal_slots := OLD.meal_slots;
      NEW.is_standalone_meal := OLD.is_standalone_meal;
      NEW.is_sharing_bundle := OLD.is_sharing_bundle;
      NEW.meal_classification_source := OLD.meal_classification_source;
      NEW.meal_classification_confidence := OLD.meal_classification_confidence;
      NEW.product_type := OLD.product_type;
      NEW.course_type := OLD.course_type;
      NEW.serving_type := OLD.serving_type;
      NEW.preparation_state := OLD.preparation_state;
      NEW.classification_version := OLD.classification_version;
      NEW.review_status := OLD.review_status;
    END IF;
    IF OLD.dietary_verified_at IS NOT NULL
      AND NEW.dietary_evidence_source IS DISTINCT FROM 'manual_review'
    THEN
      NEW.manual_override := true;
      NEW.dietary_status := OLD.dietary_status;
      NEW.dietary_evidence_source := OLD.dietary_evidence_source;
      NEW.dietary_verified_at := OLD.dietary_verified_at;
      NEW.dietary_evidence_level := OLD.dietary_evidence_level;
      NEW.certification_status := OLD.certification_status;
      NEW.certification_scope := OLD.certification_scope;
      NEW.certification_expiry_date := OLD.certification_expiry_date;
      NEW.ingredients := OLD.ingredients;
      NEW.allergens := OLD.allergens;
      NEW.possible_cross_contact := OLD.possible_cross_contact;
      NEW.ingredient_confidence := OLD.ingredient_confidence;
      NEW.ingredient_source_url := OLD.ingredient_source_url;
      NEW.ingredient_verified_at := OLD.ingredient_verified_at;
      NEW.cooking_method := OLD.cooking_method;
      NEW.portion_type := OLD.portion_type;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
