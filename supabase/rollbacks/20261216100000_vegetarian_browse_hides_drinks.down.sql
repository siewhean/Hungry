-- Undo 20261216100000_vegetarian_browse_hides_drinks.sql: Vegetarian and Vegan list drinks again.
do $$
declare
  v_fn constant regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_find constant text := $r$
      and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
           or v_query is not null or cardinality(v_food_patterns) > 0
           or c.food_category is distinct from 'Drinks')$r$;
  v_def text := pg_get_functiondef(v_fn);
begin
  if position(v_find in v_def) > 0 then
    execute replace(v_def, v_find, '');
  end if;
end $$;
