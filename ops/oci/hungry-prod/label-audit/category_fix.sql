-- Hungry food group fix (prepared Dec 27 2026, NOT run). The Dec 27 label check found dishes whose
-- food_category is empty or is not one of the app's 11 food groups (e.g. "McDonald's Core Menu",
-- "Beverages", "Hot Coffees"), so the group filters and the Home rows miss them.
-- Step 1: the dish's food_type is one the app lists (src/features/search/foodTypeGroups.ts) -> that type's group.
-- Step 2: otherwise its course is Drink -> Drinks, or Dessert & bakery -> Bakery & Desserts.
-- Step 3: otherwise the old category's own name says the group (Beverages -> Drinks, Desserts -> Bakery & Desserts,
--         Sides -> Snacks & Sides, Combos -> Sets & Bundles, Noodles, Rice, Soups).
-- Anything else is left as it is and listed. Old values are kept in app_private.category_fix_20261227.
-- Trial (changes nothing): psql ... -v mode=trial -f category_fix.sql
-- Apply: psql ... -v mode=apply -f category_fix.sql, then publish the catalog. Undo: category_fix_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '20min';
begin;
do $$ begin
  if to_regclass('app_private.category_fix_20261227') is not null then
    raise exception 'app_private.category_fix_20261227 already exists: this fix was applied before';
  end if;
end $$;
create table app_private.category_fix_20261227 (id text primary key, old_category text, new_category text, step text);
create temp table tg (food_type text primary key, grp text) on commit drop;
insert into tg values
 ('coffee','Drinks'),
 ('tea','Drinks'),
 ('kopi & teh','Drinks'),
 ('bubble tea','Drinks'),
 ('juices & smoothies','Drinks'),
 ('milk & chocolate drinks','Drinks'),
 ('soft drinks & water','Drinks'),
 ('alcoholic drinks','Drinks'),
 ('cakes & tarts','Bakery & Desserts'),
 ('bread & pastries','Bakery & Desserts'),
 ('local desserts','Bakery & Desserts'),
 ('waffles & pancakes','Bakery & Desserts'),
 ('cookies & biscuits','Bakery & Desserts'),
 ('ice cream','Bakery & Desserts'),
 ('desserts (other)','Bakery & Desserts'),
 ('donuts & churros','Bakery & Desserts'),
 ('sandwiches & wraps','Western'),
 ('burgers','Western'),
 ('fried chicken','Western'),
 ('pasta','Western'),
 ('breakfast & brunch','Western'),
 ('fries & sides','Western'),
 ('salads & bowls','Western'),
 ('steak & grill','Western'),
 ('pizza','Western'),
 ('hot dogs & sausages','Western'),
 ('mexican','Western'),
 ('western mains','Western'),
 ('western soups','Western'),
 ('fish & chips','Western'),
 ('kaya toast','Local Favourites'),
 ('kueh','Local Favourites'),
 ('zi char','Local Favourites'),
 ('dumplings','Local Favourites'),
 ('dim sum & bao','Local Favourites'),
 ('otah','Local Favourites'),
 ('ayam penyet & indonesian','Local Favourites'),
 ('roti prata','Local Favourites'),
 ('crab & lobster','Local Favourites'),
 ('chee cheong fun','Local Favourites'),
 ('curry puff','Local Favourites'),
 ('satay','Local Favourites'),
 ('thosai','Local Favourites'),
 ('popiah','Local Favourites'),
 ('fish head curry','Local Favourites'),
 ('carrot cake (chai tow kway)','Local Favourites'),
 ('murtabak','Local Favourites'),
 ('oyster omelette','Local Favourites'),
 ('rojak','Local Favourites'),
 ('chicken dishes','Mains'),
 ('seafood dishes','Mains'),
 ('vegetable dishes','Mains'),
 ('pork dishes','Mains'),
 ('meat dishes','Mains'),
 ('egg dishes','Mains'),
 ('fried rice','Rice'),
 ('rice dishes (other)','Rice'),
 ('nasi lemak','Rice'),
 ('curry rice','Rice'),
 ('donburi & rice bowls','Rice'),
 ('chicken rice','Rice'),
 ('porridge','Rice'),
 ('nasi padang & malay','Rice'),
 ('bento','Rice'),
 ('char siew & roast meat','Rice'),
 ('claypot','Rice'),
 ('biryani','Rice'),
 ('duck rice','Rice'),
 ('laksa','Noodles'),
 ('noodles (other)','Noodles'),
 ('mee siam','Noodles'),
 ('bee hoon','Noodles'),
 ('bak chor mee','Noodles'),
 ('mee rebus','Noodles'),
 ('prawn noodles','Noodles'),
 ('mee goreng','Noodles'),
 ('ramen','Noodles'),
 ('udon & soba','Noodles'),
 ('hor fun','Noodles'),
 ('curry noodles','Noodles'),
 ('lor mee','Noodles'),
 ('beef noodles','Noodles'),
 ('hokkien mee','Noodles'),
 ('la mian','Noodles'),
 ('char kway teow','Noodles'),
 ('fishball noodles','Noodles'),
 ('wanton mee','Noodles'),
 ('pad thai','Noodles'),
 ('ban mian','Noodles'),
 ('japanese dishes','Asian'),
 ('sushi & sashimi','Asian'),
 ('thai','Asian'),
 ('kebab & middle eastern','Asian'),
 ('indian curry & naan','Asian'),
 ('korean','Asian'),
 ('chinese dishes','Asian'),
 ('vietnamese & spring rolls','Asian'),
 ('set meals & bundles','Sets & Bundles'),
 ('sauces & add-ons','Snacks & Sides'),
 ('soups','Soups & Hotpot'),
 ('bak kut teh','Soups & Hotpot'),
 ('yong tau foo','Soups & Hotpot'),
 ('hotpot & steamboat','Soups & Hotpot'),
 ('fish soup','Soups & Hotpot'),
 ('mala','Soups & Hotpot'),
 ('herbal & meat soups','Soups & Hotpot'),
 ('tom yum','Soups & Hotpot');
create temp table groups on commit drop as select distinct grp from tg;

create temp table todo on commit drop as
select d.id, d.food_category, lower(coalesce(d.food_type, '')) as ftype, d.course,
       lower(coalesce(d.food_category, '')) as cat
from dishes d
where d.archived_at is null
  and (d.food_category is null or d.food_category not in (select grp from groups));

insert into app_private.category_fix_20261227
select t.id, t.food_category, tg.grp, '1 by type' from todo t join tg on tg.food_type = t.ftype;

insert into app_private.category_fix_20261227
select t.id, t.food_category,
       case when t.course = 'Drink' then 'Drinks' else 'Bakery & Desserts' end, '2 by course'
from todo t
where t.course in ('Drink', 'Dessert & bakery')
  and not exists (select 1 from app_private.category_fix_20261227 f where f.id = t.id);

insert into app_private.category_fix_20261227
select id, food_category, grp, '3 by old name' from (
  select t.id, t.food_category,
    case
      when t.cat ~ '\m(beverages?|drinks?|coffees?|teas?|juices?|smoothies?|milk ?teas?|frappes?|frappuccinos?|kopi|lattes?|sodas?)\M' then 'Drinks'
      when t.cat ~ '\m(desserts?|cakes?|bakery|breads?|pastr(y|ies)|tarts?|cookies?|donuts?|doughnuts?|ice ?creams?|sweets?|waffles?|pancakes?|kueh|kuih)\M' then 'Bakery & Desserts'
      when t.cat ~ '\m(combos?|sets?|bundles?|value ?meals?|platters?|meal ?deals?)\M' then 'Sets & Bundles'
      when t.cat ~ '\m(sides?|snacks?|add[- ]?ons?|extras?|sauces?|dips?|toppings?)\M' then 'Snacks & Sides'
      when t.cat ~ '\m(noodles?|ramen|udon|soba|mee|pasta)\M' and t.cat !~ '\mpasta\M' then 'Noodles'
      when t.cat ~ '\mpasta\M' then 'Western'
      when t.cat ~ '\m(rice|donburi|biryani|nasi)\M' then 'Rice'
      when t.cat ~ '\m(soups?|hotpot|steamboat)\M' then 'Soups & Hotpot'
    end as grp
  from todo t
  where not exists (select 1 from app_private.category_fix_20261227 f where f.id = t.id)
) x where grp is not null;

do $$ begin
  if exists (select 1 from app_private.category_fix_20261227 where new_category not in (select grp from groups)) then
    raise exception 'a new category is not one of the app groups';
  end if;
end $$;

update dishes d set food_category = f.new_category, updated_at = now()
from app_private.category_fix_20261227 f
where f.id = d.id and d.food_category is not distinct from f.old_category;

\echo == dishes outside the 11 groups before the fix
select count(*) from todo;
\echo == changed, by step and new group
select step, new_category, count(*) from app_private.category_fix_20261227 group by 1,2 order by 1,3 desc;
\echo == biggest old categories and where they went (top 60)
select coalesce(old_category, '(empty)') as old_category, new_category, count(*) from app_private.category_fix_20261227
group by 1,2 order by 3 desc limit 60;
\echo == left as they are, biggest old categories (top 60)
select coalesce(t.food_category, '(empty)') as old_category, count(*), max(t.ftype) as a_food_type
from todo t where not exists (select 1 from app_private.category_fix_20261227 f where f.id = t.id)
group by 1 order by 2 desc limit 60;
\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
commit;
\echo == applied. Publish the catalog to show it in the app.
\else
rollback;
\echo == trial only: nothing was changed.
\endif
