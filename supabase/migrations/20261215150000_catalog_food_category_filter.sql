-- smoke: supabase/smoke/catalog_food_category_filter.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; owner (sh) approved skipping it on 2026-12-15
-- Food groups in Search (sh, 2026-12-15: "Some dishes within the food type are not showing up as
-- the main food type is being filtered"). Each dish now has a group (dishes.food_category, such as
-- Rice, Noodles or Drinks) beside its type (dishes.food_type, such as Chicken Rice). The app sends a
-- picked group as a food keyword, so a food keyword now also matches the dish's group: picking
-- "Drinks" finds Kopi & Teh, Bubble Tea and Juices, which a match on type or name alone missed.
--
-- 1. dishes.food_category (already added by hand on the self-hosted prod database on 2026-12-15,
--    hence "if not exists") and the same column on catalog_raw_dish_cards.
-- 2. The insert trigger that copies food_type onto new cards copies food_category too, so every
--    publish and per-stall refresh carries it.
-- 3. Cards of releases that are live or can still be switched back to get their group now.
-- 4. catalog_raw_dishes_page and catalog_raw_venues_page match food keywords against the group as
--    well. Patched in place from the live bodies (as 20261114110000 did); each patch checks its hit
--    count and skips when already applied.
-- Rollback: supabase/rollbacks/20261215150000_catalog_food_category_filter.down.sql.

set local lock_timeout = '5s';

alter table public.dishes add column if not exists food_category text;
alter table public.catalog_raw_dish_cards add column if not exists food_category text;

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

update public.catalog_raw_dish_cards c
set food_category = d.food_category
from public.dishes d, public.catalog_releases r
where d.id = c.id
  and r.id = c.release_id
  and r.status in ('active', 'retired')
  and c.food_category is distinct from d.food_category;

do $$
declare
  v_page constant regprocedure :=
    'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_page);
  v_find constant text := 'c.food_type ilike any(v_food_patterns) or c.name ilike any(v_food_patterns)';
  v_repl constant text := 'c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns)';
  v_hits integer;
begin
  if position('c.food_category ilike any(v_food_patterns)' in v_def) > 0 then
    return;
  end if;
  v_hits := (length(v_def) - length(replace(v_def, v_find, ''))) / length(v_find);
  if v_hits <> 1 then
    raise exception 'catalog_raw_dishes_page: expected 1 food keyword match, found %', v_hits;
  end if;
  execute replace(v_def, v_find, v_repl);
end;
$$;

do $$
declare
  v_page constant regprocedure :=
    'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_page);
  v_find constant text := 'dc.food_type ilike any(v_food_patterns) or dc.name ilike any(v_food_patterns)';
  v_repl constant text := 'dc.food_type ilike any(v_food_patterns) or dc.food_category ilike any(v_food_patterns) or dc.name ilike any(v_food_patterns)';
  v_hits integer;
begin
  if position('dc.food_category ilike any(v_food_patterns)' in v_def) > 0 then
    return;
  end if;
  v_hits := (length(v_def) - length(replace(v_def, v_find, ''))) / length(v_find);
  if v_hits <> 1 then
    raise exception 'catalog_raw_venues_page: expected 1 food keyword match, found %', v_hits;
  end if;
  execute replace(v_def, v_find, v_repl);
end;
$$;
