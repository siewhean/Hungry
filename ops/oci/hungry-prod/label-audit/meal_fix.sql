-- Hungry meal fix (prepared Dec 27 2026, NOT run). Follows course_fix.sql (applied Dec 27, release c78f25ac).
-- That fix moved some real meals and food sets out of Main by mistake, and skipped some real drinks.
-- Rule A: meals filed under Bakery & Desserts that course_fix moved to 'Dessert & bakery' go back to Main
--         (name has a meal word such as rice, noodles, laksa, soup, and no cake, bun, pie or sweet soup word).
-- Rule B: food sets that course_fix moved to Drink go back to Main (bak chang set, toast set),
--         or to 'Dessert & bakery' when the set is a cake or other sweet with a drink.
-- Rule C: real drinks that course_fix skipped because their name had a food word (rice mochi milk)
--         become Drink, unless the name is a set, a meal or a savoury dish.
-- Only the dish name is read, never the description. Each change is kept in app_private.meal_fix_20261227.
-- Trial (changes nothing, lists every dish it would change): psql ... -v mode=trial -f meal_fix.sql
-- Apply: psql ... -v mode=apply -f meal_fix.sql, then publish the catalog. Undo: meal_fix_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '15min';
begin;
do $$ begin
  if to_regclass('app_private.course_fix_20261227') is null then
    raise exception 'app_private.course_fix_20261227 is missing (course fix not applied, or undone): nothing to correct';
  end if;
  if to_regclass('app_private.meal_fix_20261227') is not null then
    raise exception 'app_private.meal_fix_20261227 already exists: this fix was applied before';
  end if;
end $$;
create table app_private.meal_fix_20261227 (id text primary key, old_course text, new_course text, rule text);

-- word lists (whole words, lower case)
create temp table w (k text primary key, re text) on commit drop;
insert into w values
 ('meal',  '\m(rice|noodles?|mee|mee ?hoon|bee ?hoon|kway ?teow|kuay ?teow|hor ?fun|laksa|soup|porridge|congee|nasi|biryani|briyani|prata|thosai|dosa|burgers?|pasta|spaghetti|lasagne|lasagna|ramen|udon|pho|bento|don|bibimbap)\M'),
 ('sweet', '\m(cakes?|cheesecakes?|mochi|puddings?|jelly|ice ?cream|waffles?|pancakes?|crepes?|cookies?|muffins?|scones?|donuts?|doughnuts?|tarts?|pies?|puffs?|buns?|pau|bao|chendol|cendol|bubur|pulut|sago|tang ?yuan|glutinous|sticky|rice ?balls?|rice ?cakes?|rice ?dumplings?|bak ?chang|zongzi|swiss ?roll|kueh|kuih|dessert|sweet|red ?bean|green ?bean|cheng ?tng|tau ?suan|orh ?nee|yam ?paste|snow ?fungus|longan|black ?sesame|peanut ?soup|almond|durian|mango|krispies?|cereal|ondeh|bingsu|ais ?kacang|grass ?jelly|tau ?huay|beancurd|soya ?bean|pudding)\M'),
 ('set',   '(\m(set|combo|meal|bundle|value)\M|\+)'),
 ('setfood','\m(rice|noodles?|mee|nasi|laksa|soup|porridge|burgers?|pasta|spaghetti|bak ?chang|zongzi|rice ?dumplings?|sandwich(es)?|toast|buns?|pau|bao|wraps?|eggs?|chicken|fish|beef|pork|mutton|curry|prata|hotdog|hot ?dog)\M'),
 ('setsweet','\m(cakes?|cheesecakes?|cookies?|muffins?|scones?|donuts?|doughnuts?|tarts?|waffles?|pancakes?|crepes?|croissants?|pastr(y|ies)|mochi|ice ?cream|dessert)\M'),
 ('drink', '\m(milk|tea|teh|latte|lattes|coffee|kopi|cappuccino|mocha|americano|espresso|macchiato|juice|soda|smoothie|shake|frappe|frappuccino|yakult|lemonade|water|cola|coke|milo|horlicks|bandung|chrysanthemum|barley|chocolate drink|lassi|ade|slush|float|kombucha|beer|wine)\M'),
 ('notdrink','(\m(set|combo|meal|bundle|bak ?kut ?teh|noodles?|mee|laksa|soup|nasi|burgers?|pasta|prata|fish|chicken|beef|pork|mutton|lamb|duck|prawns?|curry|fried)\M|\+)');

-- Rule A
insert into app_private.meal_fix_20261227
select d.id, d.course, 'Main', 'A meal moved to dessert'
from app_private.course_fix_20261227 f join dishes d on d.id = f.id
where f.new_course = 'Dessert & bakery' and d.course = 'Dessert & bakery' and d.archived_at is null
  and lower(d.name) ~ (select re from w where k='meal')
  and lower(d.name) !~ (select re from w where k='sweet');
-- Rule B
insert into app_private.meal_fix_20261227
select d.id, d.course,
       case when lower(d.name) ~ (select re from w where k='setfood') then 'Main' else 'Dessert & bakery' end,
       'B food set moved to drink'
from app_private.course_fix_20261227 f join dishes d on d.id = f.id
where f.new_course = 'Drink' and d.course = 'Drink' and d.archived_at is null
  and lower(d.name) ~ (select re from w where k='set')
  and (lower(d.name) ~ (select re from w where k='setfood') or lower(d.name) ~ (select re from w where k='setsweet'));
-- Rule C
insert into app_private.meal_fix_20261227
select d.id, d.course, 'Drink', 'C drink left as main'
from dishes d
where d.archived_at is null and d.course = 'Main' and d.food_category = 'Drinks'
  and not exists (select 1 from app_private.course_fix_20261227 f where f.id = d.id)
  and lower(d.name) ~ (select re from w where k='drink')
  and lower(d.name) !~ (select re from w where k='notdrink');

update dishes d set course = m.new_course, updated_at = now()
from app_private.meal_fix_20261227 m where m.id = d.id and d.course = m.old_course;

\echo == changes by rule
select rule, old_course, new_course, count(*) from app_private.meal_fix_20261227 group by 1,2,3 order by 1,2,3;
\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
\echo == sample
select m.rule, d.name, m.old_course, d.course from app_private.meal_fix_20261227 m join dishes d on d.id = m.id order by random() limit 30;
commit;
\echo == applied. Publish the catalog to show it in the app.
\else
\echo == every dish the fix would change (name, outlets, rule, new course)
select m.rule, d.name, count(*) as outlets, m.new_course
from app_private.meal_fix_20261227 m join dishes d on d.id = m.id
group by 1,2,4 order by 1, 3 desc, 2;
rollback;
\echo == trial only: nothing was changed.
\endif
