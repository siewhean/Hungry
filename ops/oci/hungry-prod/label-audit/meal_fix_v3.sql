-- Hungry meal fix, version 3 (prepared Dec 30 2026, NOT run). Version 2 plus the corrections from its live trial:
-- names are read with Chinese and other non Latin letters taken out, cupcakes, white fungus and red date soups
-- stay desserts, add on lines such as "WITH RICE / BREAD" are left alone, and sticky or glutinous rice
-- desserts filed under Drinks go to Dessert & bakery instead of Drink.
-- A tea, coffee or juice with glutinous or sticky in its name stays a drink.
-- (Version 2 notes follow.) Works on the dishes as they are now,
-- without app_private.course_fix_20261227 (that table is gone from live since Dec 30).
-- Rule A: dishes filed under Bakery & Desserts with course 'Dessert & bakery' whose name has a meal word
--         (rice, noodles, laksa, soup...) and no cake, bun, pie or sweet soup word go to Main.
-- Rule B: dishes filed under Drinks with course Drink whose name is a set with food in it go to Main
--         (bak chang set, toast set), or to 'Dessert & bakery' when the set is a cake or other sweet.
-- Rule C: dishes filed under Drinks still marked Main whose name is a drink (rice mochi milk) go to Drink,
--         unless the name is a set, a meal or a savoury dish.
-- It first prints whether the Dec 27 course fix is still in the data (dishes marked Main under Drinks or
-- Bakery & Desserts; about 85,000 before that fix, about 286 after it).
-- Only the dish name is read, never the description. Each change is kept in app_private.meal_fix_20261230.
-- Trial (changes nothing, lists every dish it would change): psql ... -v mode=trial -f meal_fix_v3.sql
-- Apply: psql ... -v mode=apply -f meal_fix_v3.sql, then publish the catalog. Undo: meal_fix_v3_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '15min';
begin;
do $$ begin
  if to_regclass('app_private.meal_fix_20261230') is not null then
    raise exception 'app_private.meal_fix_20261230 already exists: this fix was applied before';
  end if;
end $$;
\echo == is the Dec 27 course fix still in the data? (Main under Drinks or Bakery & Desserts, shown dishes)
select food_category, count(*) as still_main from dishes
where archived_at is null and course = 'Main' and food_category in ('Drinks', 'Bakery & Desserts') group by 1 order by 1;
create table app_private.meal_fix_20261230 (id text primary key, old_course text, new_course text, rule text);
-- word lists (whole words, lower case)
create temp table w (k text primary key, re text) on commit drop;
insert into w values
 ('meal',  '\m(rice|noodles?|mee|mee ?hoon|bee ?hoon|kway ?teow|kuay ?teow|hor ?fun|laksa|soup|porridge|congee|nasi|biryani|briyani|prata|thosai|dosa|burgers?|pasta|spaghetti|lasagne|lasagna|ramen|udon|pho|bento|don|bibimbap)\M'),
 ('sweet', '\m(cakes?|cheesecakes?|mochi|puddings?|jelly|ice ?cream|waffles?|pancakes?|crepes?|cookies?|muffins?|scones?|donuts?|doughnuts?|tarts?|pies?|puffs?|buns?|pau|bao|chendol|cendol|bubur|pulut|sago|tang ?yuan|glutinous|sticky|rice ?balls?|rice ?cakes?|rice ?dumplings?|bak ?chang|zongzi|swiss ?roll|kueh|kuih|dessert|sweet|red ?bean|green ?bean|cheng ?tng|tau ?suan|orh ?nee|yam ?paste|snow ?fungus|longan|black ?sesame|peanut ?soup|almond|durian|mango|krispies?|cereal|ondeh|bingsu|ais ?kacang|grass ?jelly|tau ?huay|beancurd|soya ?bean|cupcakes?|fungus|red ?dates?|sweet ?soup|tong ?sui|tang ?shui|bobochacha|bubur)\M'),
 ('set',   '(\m(set|combo|meal|bundle|value)\M|\+)'),
 ('setfood','\m(rice|noodles?|mee|nasi|laksa|soup|porridge|burgers?|pasta|spaghetti|bak ?chang|zongzi|rice ?dumplings?|sandwich(es)?|toast|buns?|pau|bao|wraps?|eggs?|chicken|fish|beef|pork|mutton|curry|prata|hotdog|hot ?dog)\M'),
 ('setsweet','\m(cakes?|cheesecakes?|cookies?|muffins?|scones?|donuts?|doughnuts?|tarts?|waffles?|pancakes?|crepes?|croissants?|pastr(y|ies)|mochi|ice ?cream|dessert)\M'),
 ('addon', '^\s*((with|add|extra|add ?on|addon|upgrade|change|top ?up)\M|\+)'),
 ('dessertdrink', '\m(glutinous|sticky|pulut|bubur|chendol|cendol|ais ?kacang|tau ?suan|sago ?gula)\M'),
 ('teacoffee', '\m(tea|teas|teh|coffee|kopi|latte|lattes|juice|soda|milk ?tea|brewed)\M'),
 ('drink', '\m(milk|tea|teh|latte|lattes|coffee|kopi|cappuccino|mocha|americano|espresso|macchiato|juice|soda|smoothie|shake|frappe|frappuccino|yakult|lemonade|water|cola|coke|milo|horlicks|bandung|chrysanthemum|barley|chocolate drink|lassi|ade|slush|float|kombucha|beer|wine)\M'),
 ('notdrink','(\m(set|combo|meal|bundle|bak ?kut ?teh|noodles?|mee|laksa|soup|nasi|burgers?|pasta|prata|fish|chicken|beef|pork|mutton|lamb|duck|prawns?|curry|fried)\M|\+)');

-- Rule A
insert into app_private.meal_fix_20261230
select d.id, d.course, 'Main', 'A meal filed as dessert'
from dishes d
where d.archived_at is null
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='addon') and d.course = 'Dessert & bakery' and d.food_category = 'Bakery & Desserts'
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='meal')
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='sweet');
-- Rule B
insert into app_private.meal_fix_20261230
select d.id, d.course,
       case when lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='setfood') then 'Main' else 'Dessert & bakery' end,
       'B food set filed as drink'
from dishes d
where d.archived_at is null
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='addon') and d.course = 'Drink' and d.food_category = 'Drinks'
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='set')
  and (lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='setfood') or lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='setsweet'));
-- Rule C
insert into app_private.meal_fix_20261230
select d.id, d.course,
       case when lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='dessertdrink')
                 and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='teacoffee') then 'Dessert & bakery' else 'Drink' end,
       'C drink left as main'
from dishes d
where d.archived_at is null
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='addon') and d.course = 'Main' and d.food_category = 'Drinks'
  and (lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='drink') or lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) ~ (select re from w where k='dessertdrink'))
  and lower(regexp_replace(d.name, '[^A-Za-z0-9&+ ]+', ' ', 'g')) !~ (select re from w where k='notdrink');

update dishes d set course = m.new_course, updated_at = now()
from app_private.meal_fix_20261230 m where m.id = d.id and d.course = m.old_course;

\echo == changes by rule
select rule, old_course, new_course, count(*) from app_private.meal_fix_20261230 group by 1,2,3 order by 1,2,3;
\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
\echo == sample
select m.rule, d.name, m.old_course, d.course from app_private.meal_fix_20261230 m join dishes d on d.id = m.id order by random() limit 30;
commit;
\echo == applied. Publish the catalog to show it in the app.
\else
\echo == every dish the fix would change (name, outlets, rule, new course)
select m.rule, d.name, count(*) as outlets, m.new_course
from app_private.meal_fix_20261230 m join dishes d on d.id = m.id
group by 1,2,4 order by 1, 3 desc, 2;
rollback;
\echo == trial only: nothing was changed.
\endif
