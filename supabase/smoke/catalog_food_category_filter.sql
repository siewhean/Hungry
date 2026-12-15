-- Smoke checks for 20261215150000_catalog_food_category_filter.sql.
-- 1. Both page functions match food keywords against the dish's group.
-- 2. A new dish card copies its dish's group.
-- Runs in a transaction and rolls back, so it runs on prod too.

begin;

do $$
begin
  if position('c.food_category ilike any(v_food_patterns)' in pg_get_functiondef(
       'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure)) = 0 then
    raise exception 'catalog_raw_dishes_page does not match food keywords against food_category';
  end if;
  if position('dc.food_category ilike any(v_food_patterns)' in pg_get_functiondef(
       'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure)) = 0 then
    raise exception 'catalog_raw_venues_page does not match food keywords against food_category';
  end if;
  if position('food_category' in pg_get_functiondef('public.catalog_raw_dish_cards_fill_food_type()'::regprocedure)) = 0 then
    raise exception 'catalog_raw_dish_cards_fill_food_type does not copy food_category';
  end if;
end;
$$;

-- Every card of the active release carries its dish's group.
do $$
declare
  v_missing bigint;
begin
  select count(*) into v_missing
  from public.catalog_raw_dish_cards c
  join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
  join public.dishes d on d.id = c.id
  where c.food_category is distinct from d.food_category;
  if v_missing > 0 then
    raise exception '% active dish cards do not carry their dish''s food_category', v_missing;
  end if;
end;
$$;

rollback;
