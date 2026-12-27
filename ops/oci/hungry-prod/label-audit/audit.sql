-- Hungry label audit, Dec 27 2026. READ ONLY: no table is changed (one temporary view, gone after the run).
-- Run on the live server: sudo docker exec -i hungry-prod-db psql -U postgres -X -q -v ON_ERROR_STOP=1 < audit.sql
\pset pager off
set statement_timeout = '10min';
-- A temporary view lives only for this run; after it, the session is read only.
create temp view live as
select d.*, v.name as venue_name, v.operating_hours, v.dietary_tags as venue_tags,
       lower(d.name || ' ' || coalesce(d.description, '')) as txt
from dishes d join venues v on v.id = d.venue_id
where d.archived_at is null and coalesce(d.menu_approved_for_display, true);
set default_transaction_read_only = on;

\echo == 1. How many shown dishes are missing each label
select count(*) as dishes,
  count(*) filter (where food_type is null) as no_food_type,
  count(*) filter (where food_category is null) as no_category,
  count(*) filter (where course is null) as no_course,
  count(*) filter (where dietary_status is null or dietary_status->>'labelled_at' is null) as no_dietary_label,
  count(*) filter (where not exists (select 1 from dish_taste_vectors t where t.dish_id = live.id)) as no_taste,
  count(*) filter (where exists (select 1 from dish_taste_vectors t where t.dish_id = live.id and coalesce(t.confidence,0) = 0)) as taste_default_only
from live;

\echo == 2. Same, by where the dish came from
select source_type, count(*) as dishes,
  count(*) filter (where food_category is null) as no_category,
  count(*) filter (where dietary_status->>'labelled_at' is null) as no_dietary_label,
  count(*) filter (where not exists (select 1 from dish_taste_vectors t where t.dish_id = live.id and coalesce(t.confidence,0) > 0)) as no_real_taste
from live group by 1 order by 2 desc limit 15;

\echo == 3. Course against category (rows that disagree)
select course, food_category, count(*) from live
where (course = 'Drink' and food_category is distinct from 'Drinks')
   or (food_category = 'Drinks' and course is distinct from 'Drink')
   or (course = 'Dessert & bakery' and food_category in ('Rice','Noodles','Mains','Soups & Hotpot'))
   or (course = 'Main' and food_category in ('Drinks','Bakery & Desserts'))
group by 1,2 order by 3 desc limit 20;

\echo == 4. Drinks that look like food, and food that looks like drinks
select 'drink named like food' as issue, count(*) from live
where food_category = 'Drinks' and txt ~ '\m(rice|noodles?|mee|chicken|fish|burger|pasta|prata|nasi|laksa|soup)\M'
  and txt !~ '\m(milk ?tea|bubble|boba|latte|kopi|teh|juice|smoothie|shake|soda|lemonade|chicken essence)\M'
union all
select 'food named like drink', count(*) from live
where food_category is distinct from 'Drinks' and course is distinct from 'Drink'
  and name ~* '^(iced |hot )?(kopi|teh|latte|americano|cappuccino|milo|lemon tea|green tea|coke|sprite|100plus|mineral water)\M';

\echo == 5. Dietary labels that contradict the dish name
with f as (
  select l.id, l.name, l.txt, l.venue_name, df.slug
  from live l join dish_dietary_flags ddf on ddf.dish_id = l.id join dietary_flags df on df.id = ddf.dietary_flag_id
  where df.slug in ('halal','vegetarian','vegan'))
select slug, count(*) as wrong_looking, (array_agg(name || ' @ ' || venue_name))[1:8] as examples from f
where (slug = 'halal' and txt ~ '\m(pork|bacon|ham|lard|char ?si[eu]w|siew ?yuk|bak kut teh|luncheon|beer|wine|sake|soju|whisk(e)?y|rum|vodka|liqueur)\M')
   or (slug in ('vegetarian','vegan') and txt ~ '\m(chicken|beef|pork|fish|prawns?|shrimps?|lamb|mutton|duck|crab|squid|sotong|anchov(y|ies)|ikan bilis|bacon|ham|sausage|seafood|oysters?|lala|clams?|salmon|tuna|cha?r ?si[eu]w|lard|otah|fishball)\M'
        and txt !~ '\m(mock|vegetarian|vegan|plant|meatless|impossible|beyond)\M')
   or (slug = 'vegan' and txt ~ '\m(eggs?|cheese|milk|butter|cream|yogh?urt|honey|mayo|mayonnaise|ghee|paneer)\M'
        and txt !~ '\m(oat milk|soy milk|almond milk|vegan|plant|dairy.free)\M')
group by 1 order by 1;

\echo == 6. Halal tag on dishes at stalls not tagged halal, and the other way round
select
  count(*) filter (where h.dish_id is not null and not ('halal' = any(coalesce(venue_tags,'{}')))) as halal_dish_stall_not_halal,
  count(*) filter (where h.dish_id is null and 'halal' = any(coalesce(venue_tags,'{}'))
                     and txt !~ '\m(pork|bacon|ham|lard|beer|wine)\M') as stall_halal_dish_not
from live left join (select ddf.dish_id from dish_dietary_flags ddf join dietary_flags df on df.id = ddf.dietary_flag_id where df.slug = 'halal') h on h.dish_id = live.id;

\echo == 7. Taste values that contradict the dish name (only dishes with a real taste value)
select issue, count(*), (array_agg(name))[1:8] as examples from (
  select l.name,
    case
      when l.txt ~ '\m(mala|sambal|chill?i|chili|spicy|tom yum|vindaloo|buldak|sichuan|szechuan|jalapeno|rendang|assam|laksa|green curry|red curry)\M'
           and t.spicy < 5 then 'spicy name, low spicy'
      when l.txt ~ '\m(kosong|unsweetened|no sugar|sugar.free)\M' and t.sweet > 5 then 'no sugar name, high sweet'
      when l.food_category = 'Bakery & Desserts' and l.txt !~ '\m(curry|chicken|tuna|sardine|savou?ry|cheese|ham|sausage|floss|garlic)\M' and t.sweet < 5 then 'dessert, low sweet'
      when l.txt ~ '\m(plain|steamed) (rice|bread|bun)\M' and (t.spicy > 5 or t.sweet > 6) then 'plain dish, strong taste'
    end as issue
  from live l join dish_taste_vectors t on t.dish_id = l.id
  where coalesce(t.confidence,0) > 0) x
where issue is not null group by 1 order by 2 desc;

\echo == 8. Opening hours of stalls that have shown dishes
select count(distinct venue_id) as stalls,
  count(distinct venue_id) filter (where coalesce(btrim(operating_hours),'') = '') as stalls_no_hours,
  count(*) filter (where coalesce(btrim(operating_hours),'') = '') as dishes_at_stalls_no_hours,
  count(*) filter (where coalesce(btrim(operating_hours),'') = '' and availability_flags::text ilike '%dinner%') as no_hours_but_dinner_flag
from live;

\echo == 9. Sample of hours text, to check the app can read it
select operating_hours, count(*) as stalls from (select distinct venue_id, operating_hours from live) s
group by 1 order by 2 desc limit 25;

