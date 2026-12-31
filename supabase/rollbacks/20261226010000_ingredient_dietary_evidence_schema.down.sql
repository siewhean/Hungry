-- down-loses-data: drops the 16 newly-added nullable ingredient/dietary metadata columns
-- Down migration for 20261226010000_ingredient_dietary_evidence_schema.sql

DROP TRIGGER IF EXISTS trg_dishes_preserve_manual_override_v1 ON public.dishes;
DROP FUNCTION IF EXISTS public.preserve_manual_dish_override_v1();
DROP INDEX IF EXISTS public.idx_dishes_manual_override_v1;

ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_certification_scope_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_dietary_evidence_level_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_portion_type_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_cooking_method_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_ingredient_confidence_check;
ALTER TABLE public.dishes DROP CONSTRAINT IF EXISTS dishes_certification_status_check;

ALTER TABLE public.dishes
  DROP COLUMN IF EXISTS manual_override,
  DROP COLUMN IF EXISTS classification_version,
  DROP COLUMN IF EXISTS possible_cross_contact,
  DROP COLUMN IF EXISTS certification_scope,
  DROP COLUMN IF EXISTS certification_expiry_date,
  DROP COLUMN IF EXISTS dietary_evidence_level,
  DROP COLUMN IF EXISTS ingredient_verified_at,
  DROP COLUMN IF EXISTS ingredient_source_url,
  DROP COLUMN IF EXISTS portion_type,
  DROP COLUMN IF EXISTS cooking_method,
  DROP COLUMN IF EXISTS ingredient_confidence,
  DROP COLUMN IF EXISTS certification_status,
  DROP COLUMN IF EXISTS dietary_verified_at,
  DROP COLUMN IF EXISTS dietary_evidence_source,
  DROP COLUMN IF EXISTS allergens,
  DROP COLUMN IF EXISTS ingredients;
