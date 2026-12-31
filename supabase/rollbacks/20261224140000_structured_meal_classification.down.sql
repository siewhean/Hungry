-- down-loses-data: removes Phase 2 structured meal classification columns and trigger from dishes/cards
drop index if exists public.idx_dishes_meal_slots_gin;
drop index if exists public.idx_dishes_venue_standalone_meal;

drop trigger if exists trg_preserve_manual_meal_classification on public.dishes;
drop function if exists app_private.preserve_manual_meal_classification();

create or replace function public.catalog_raw_dish_cards_fill_food_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_type is null or new.food_category is null then
    select coalesce(new.food_type, d.food_type), coalesce(new.food_category, d.food_category)
      into new.food_type, new.food_category
    from public.dishes d
    where d.id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_raw_dish_cards_fill_food_type() from public, anon, authenticated;

alter table public.catalog_raw_dish_cards
  drop column if exists meal_classification_confidence,
  drop column if exists meal_classification_source,
  drop column if exists is_sharing_bundle,
  drop column if exists is_standalone_meal,
  drop column if exists meal_slots;

alter table public.dishes
  drop constraint if exists dishes_meal_classification_confidence_check,
  drop constraint if exists dishes_meal_classification_source_check,
  drop constraint if exists dishes_meal_slots_check,
  drop column if exists meal_classification_confidence,
  drop column if exists meal_classification_source,
  drop column if exists is_sharing_bundle,
  drop column if exists is_standalone_meal,
  drop column if exists meal_slots;
