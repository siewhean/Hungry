-- Smoke check for 20261216100000_vegetarian_browse_hides_drinks.sql. Read only.
do $$
begin
  if position('c.food_category is distinct from ''Drinks''' in pg_get_functiondef(
       'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure)) = 0 then
    raise exception 'catalog_raw_dishes_page does not leave drinks out of Vegetarian and Vegan';
  end if;
end $$;
