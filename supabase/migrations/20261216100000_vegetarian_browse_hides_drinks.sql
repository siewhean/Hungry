-- smoke: supabase/smoke/vegetarian_browse_hides_drinks.sql
-- no-rehearsal: Owner approved 2026-12-16; applied to the live Oracle database by hand after the catch-up of 32 migrations, checked first in a rolled-back trial.
-- Vegetarian and Vegan in browse were mostly drinks: 61,632 of the 64,218 vegetarian dishes are
-- drinks. With either flag, and no typed query or picked food type, the dish list now leaves out
-- dishes whose group is Drinks. The anchor is the dietary line as 20261128121000 left it. Picking a drink type (or typing "kopi") still shows drinks.
do $$
declare
  v_fn constant regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_find constant text := $f$and c.dietary_flags @> array_remove(coalesce(p_dietary_flags, '{}'), 'halal')$f$;
  v_repl constant text := $r$and c.dietary_flags @> array_remove(coalesce(p_dietary_flags, '{}'), 'halal')
      and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
           or v_query is not null or cardinality(v_food_patterns) > 0
           or c.food_category is distinct from 'Drinks')$r$;
  v_def text := pg_get_functiondef(v_fn);
  v_hits integer;
begin
  if position('c.food_category is distinct from ''Drinks''' in v_def) > 0 then
    return;
  end if;
  v_hits := (length(v_def) - length(replace(v_def, v_find, ''))) / length(v_find);
  if v_hits <> 1 then
    raise exception 'catalog_raw_dishes_page: expected 1 dietary filter anchor, found %', v_hits;
  end if;
  execute replace(v_def, v_find, v_repl);
end $$;
