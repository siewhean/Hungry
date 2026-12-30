-- Hungry food group fix, version 2 (prepared Dec 30 2026, NOT run). Version 1 plus the corrections from its live trial.
-- Dishes whose food_category is empty or is not one of the app's 11 food groups get a group, in this order:
-- Version 2 after its live trial: "Steamed Buns" names both Local Favourites and Bakery, and "Soup & Focaccia"
-- names Soups and Bakery, so the dish name picks between them.
-- Step 1: the old category's own name names exactly one group ("Sides & Snacks" -> Snacks & Sides, "Beverages" -> Drinks,
--         "Appetisers" -> Snacks & Sides, "Junior Meals" -> Sets & Bundles, "Bakery" -> Bakery & Desserts).
-- Step 2: the old category names two or more groups ("Drinks/Desserts", "Humfull Prawn Laksa & Ok Chicken Rice",
--         "Rice Meals"): the dish's own name picks one of them; if it doesn't, the dish goes on to step 3.
-- Step 3: the dish's food_type is one the app lists (src/features/search/foodTypeGroups.ts), or is a group name
--         itself such as "Snacks & Sides" -> that group.
-- Step 4: its course is Drink -> Drinks, or Dessert & bakery -> Bakery & Desserts.
-- Anything else is left as it is and listed. Old values are kept in app_private.category_fix_20261230.
-- Trial (changes nothing): psql ... -v mode=trial -f category_fix_v2.sql
-- Apply: psql ... -v mode=apply -f category_fix_v2.sql, then publish the catalog. Undo: category_fix_v2_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '20min';
begin;
do $$ begin
  if to_regclass('app_private.category_fix_20261230') is not null then
    raise exception 'app_private.category_fix_20261230 already exists: this fix was applied before';
  end if;
end $$;
create table app_private.category_fix_20261230 (id text primary key, old_category text, new_category text, step text);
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
insert into tg select lower(grp), grp from groups on conflict (food_type) do nothing;

-- words that name a group, for old category names and for dish names
create temp table cw (grp text, re text) on commit drop;
insert into cw values
 ('Drinks', '\m(beverages?|drinks?|coffees?|teas?|juices?|smoothies?|milk ?teas?|frappes?|frappuccinos?|kopi|lattes?|sodas?|milkshakes?|shakes?)\M'),
 ('Bakery & Desserts', '\m(desserts?|cakes?|cupcakes?|bakery|bakes?|breads?|pastr(y|ies)|tarts?|cookies?|donuts?|doughnuts?|ice ?creams?|sweets?|waffles?|pancakes?|kueh|kuih|puddings?|buns?|focaccia|baguettes?|croissants?|bagels?|loaf|loaves)\M'),
 ('Local Favourites', '\m(steamed ?buns?|pau|paos?|baos?|dim ?sum|dumplings?|zi ?char|satay|otah|popiah|roti ?prata|prata|murtabak|thosai|kaya ?toast)\M'),
 ('Sets & Bundles', '\m(combos?|sets?|bundles?|meals?|platters?|deals?)\M'),
 ('Snacks & Sides', '\m(sides?|snacks?|add ?ons?|extras?|sauces?|dips?|toppings?|appeti[sz]ers?|starters?|small ?bites?|finger ?food)\M'),
 ('Noodles', '\m(noodles?|ramen|udon|soba|mee|mee ?hoon|bee ?hoon|kway ?teow|kuay ?teow|hor ?fun|laksa|pho|la ?mian|ban ?mian)\M'),
 ('Western', '\m(pasta|spaghetti|burgers?|pizzas?|sandwich(es)?|wraps?|western|grill|steaks?|fries)\M'),
 ('Rice', '\m(rice|donburi|biryani|briyani|nasi|bento|porridge|congee)\M'),
 ('Soups & Hotpot', '\m(soups?|hotpot|hot ?pot|steamboat|mala|yong ?tau ?foo|bak ?kut ?teh)\M');

create temp table todo on commit drop as
select d.id, d.food_category, lower(coalesce(d.food_type, '')) as ftype, d.course,
       lower(regexp_replace(coalesce(d.food_category, ''), '[^A-Za-z0-9& ]+', ' ', 'g')) as cat,
       lower(regexp_replace(d.name, '[^A-Za-z0-9& ]+', ' ', 'g')) as dn
from dishes d
where d.archived_at is null
  and (d.food_category is null or d.food_category not in (select grp from groups));

create temp table catg on commit drop as
select t.id, array_agg(cw.grp order by cw.grp) as grps
from todo t join cw on t.cat ~ cw.re group by t.id;

-- Step 1
insert into app_private.category_fix_20261230
select t.id, t.food_category, c.grps[1], '1 old name, one group'
from todo t join catg c on c.id = t.id where cardinality(c.grps) = 1;

-- Step 2
insert into app_private.category_fix_20261230
select id, food_category, grps2[1], '2 old name, dish name picks' from (
  select t.id, t.food_category,
         array(select cw.grp from cw where cw.grp = any(c.grps) and t.dn ~ cw.re) as grps2
  from todo t join catg c on c.id = t.id where cardinality(c.grps) > 1
) x where cardinality(grps2) = 1;

-- Step 3
insert into app_private.category_fix_20261230
select t.id, t.food_category, tg.grp, '3 by type' from todo t join tg on tg.food_type = t.ftype
where not exists (select 1 from app_private.category_fix_20261230 f where f.id = t.id);

-- Step 4
insert into app_private.category_fix_20261230
select t.id, t.food_category,
       case when t.course = 'Drink' then 'Drinks' else 'Bakery & Desserts' end, '4 by course'
from todo t
where t.course in ('Drink', 'Dessert & bakery')
  and not exists (select 1 from app_private.category_fix_20261230 f where f.id = t.id);

do $$ begin
  if exists (select 1 from app_private.category_fix_20261230 where new_category not in (select grp from groups)) then
    raise exception 'a new category is not one of the app groups';
  end if;
end $$;

update dishes d set food_category = f.new_category, updated_at = now()
from app_private.category_fix_20261230 f
where f.id = d.id and d.food_category is not distinct from f.old_category;

\echo == dishes outside the 11 groups before the fix
select count(*) from todo;
\echo == changed, by step and new group
select step, new_category, count(*) from app_private.category_fix_20261230 group by 1,2 order by 1,3 desc;
\echo == biggest old categories and where they went (top 80)
select coalesce(old_category, '(empty)') as old_category, new_category, count(*) from app_private.category_fix_20261230
group by 1,2 order by 3 desc limit 80;
\echo == left as they are, biggest old categories (top 60)
select coalesce(t.food_category, '(empty)') as old_category, count(*), max(t.ftype) as a_food_type
from todo t where not exists (select 1 from app_private.category_fix_20261230 f where f.id = t.id)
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
