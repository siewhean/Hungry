-- down-loses-data: catalog_raw_dish_cards.food_category is a copy of dishes.food_category, which stays
-- Undo 20261215150000_catalog_food_category_filter: food keywords match type and name only again,
-- and new cards stop copying the dish's group. The catalog_raw_dish_cards.food_category column is
-- dropped (it is rebuilt from dishes on the next publish). dishes.food_category stays, because it
-- holds the 2026-12-15 labels, which were loaded outside this migration and have their own backup.

set local lock_timeout = '5s';

do $$
declare
  v_page constant regprocedure :=
    'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_page);
  v_new constant text := ' or c.food_category ilike any(v_food_patterns)';
begin
  if position(v_new in v_def) = 0 then
    return;
  end if;
  execute replace(v_def, v_new, '');
end;
$$;

do $$
declare
  v_page constant regprocedure :=
    'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_page);
  v_new constant text := ' or dc.food_category ilike any(v_food_patterns)';
begin
  if position(v_new in v_def) = 0 then
    return;
  end if;
  execute replace(v_def, v_new, '');
end;
$$;

create or replace function public.catalog_raw_dish_cards_fill_food_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_type is null then
    select d.food_type into new.food_type from public.dishes d where d.id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.catalog_raw_dish_cards_fill_food_type() from public, anon, authenticated;

alter table public.catalog_raw_dish_cards drop column if exists food_category;
