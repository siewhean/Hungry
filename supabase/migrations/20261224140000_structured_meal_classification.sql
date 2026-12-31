-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/structured_meal_classification.sql
-- Phase 2: Structured meal-slot classification columns, manual-override preservation trigger,
-- snapshot-card propagation, and partial/GIN indexes on public.dishes.
-- Rollback: supabase/rollbacks/20261224140000_structured_meal_classification.down.sql

set local lock_timeout = '5s';

alter table public.dishes
  add column if not exists meal_slots text[],
  add column if not exists is_standalone_meal boolean,
  add column if not exists is_sharing_bundle boolean not null default false,
  add column if not exists meal_classification_source text,
  add column if not exists meal_classification_confidence numeric(3, 2);

alter table public.dishes drop constraint if exists dishes_meal_slots_check;
alter table public.dishes
  add constraint dishes_meal_slots_check check (
    meal_slots is null
    or meal_slots <@ array['breakfast', 'lunch', 'dinner', 'supper']::text[]
  );

alter table public.dishes drop constraint if exists dishes_meal_classification_source_check;
alter table public.dishes
  add constraint dishes_meal_classification_source_check check (
    meal_classification_source is null
    or meal_classification_source in ('manual', 'catalog_verified', 'auto_high_conf', 'heuristic')
  );

alter table public.dishes drop constraint if exists dishes_meal_classification_confidence_check;
alter table public.dishes
  add constraint dishes_meal_classification_confidence_check check (
    meal_classification_confidence is null
    or (meal_classification_confidence >= 0 and meal_classification_confidence <= 1)
  );

alter table public.catalog_raw_dish_cards
  add column if not exists meal_slots text[],
  add column if not exists is_standalone_meal boolean,
  add column if not exists is_sharing_bundle boolean not null default false,
  add column if not exists meal_classification_source text,
  add column if not exists meal_classification_confidence numeric(3, 2);

-- Ensure manual meal classifications survive future catalogue imports and automated backfills.
create or replace function app_private.preserve_manual_meal_classification()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.meal_classification_source = 'manual'
     and new.meal_classification_source is distinct from 'manual' then
    new.meal_slots := old.meal_slots;
    new.is_standalone_meal := old.is_standalone_meal;
    new.is_sharing_bundle := old.is_sharing_bundle;
    new.meal_classification_source := old.meal_classification_source;
    new.meal_classification_confidence := old.meal_classification_confidence;
  end if;
  return new;
end;
$$;

revoke all on function app_private.preserve_manual_meal_classification() from public, anon, authenticated;

drop trigger if exists trg_preserve_manual_meal_classification on public.dishes;
create trigger trg_preserve_manual_meal_classification
before update on public.dishes
for each row
execute function app_private.preserve_manual_meal_classification();

-- Propagate structured meal columns alongside food_type and food_category on release publish.
create or replace function public.catalog_raw_dish_cards_fill_food_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_type is null
     or new.food_category is null
     or new.meal_slots is null
     or new.is_standalone_meal is null
     or new.meal_classification_source is null then
    select
      coalesce(new.food_type, d.food_type),
      coalesce(new.food_category, d.food_category),
      coalesce(new.meal_slots, d.meal_slots),
      coalesce(new.is_standalone_meal, d.is_standalone_meal),
      coalesce(new.is_sharing_bundle, d.is_sharing_bundle, false),
      coalesce(new.meal_classification_source, d.meal_classification_source),
      coalesce(new.meal_classification_confidence, d.meal_classification_confidence)
    into
      new.food_type,
      new.food_category,
      new.meal_slots,
      new.is_standalone_meal,
      new.is_sharing_bundle,
      new.meal_classification_source,
      new.meal_classification_confidence
    from public.dishes d
    where d.id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_raw_dish_cards_fill_food_type() from public, anon, authenticated;

create index if not exists idx_dishes_venue_standalone_meal
  on public.dishes (venue_id)
  where archived_at is null and not merchant_draft and price > 0 and is_standalone_meal = true;

create index if not exists idx_dishes_meal_slots_gin
  on public.dishes using gin (meal_slots)
  where meal_slots is not null;
