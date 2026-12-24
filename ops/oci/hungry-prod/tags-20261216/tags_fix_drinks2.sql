-- Follow-up to tags_fix_drinks.sql (Dec 16): that step gave back old tags to every dish filed under Drinks,
-- but some of those are food (Fishball On-Stik, Branzino). This re-applies the rules to dishes under Drinks.
\set ON_ERROR_STOP on
begin;
\ir tags_rules.sql
create temp table again as
select r.* from dish_rules r join public.dishes d on d.id = r.id
where d.food_category = 'Drinks' and (r.pork or r.beef or r.shellfish or r.fish or r.other_meat);
create temp table gone as
with g as (
  delete from public.dish_dietary_flags ddf
  using again a, public.dietary_flags f
  where ddf.dish_id = a.id and ddf.dietary_flag_id = f.id and (
       (f.slug::text in ('pork_free', 'halal') and a.pork)
    or (f.slug::text = 'beef_free' and a.beef)
    or (f.slug::text = 'shellfish_free' and a.shellfish)
    or (f.slug::text = 'fish_free' and a.fish)
    or (f.slug::text in ('vegetarian', 'vegan') and (a.pork or a.beef or a.shellfish or a.fish or a.other_meat))
    or (f.slug::text = 'pescatarian' and (a.pork or a.beef or a.other_meat)))
  returning ddf.dish_id, f.slug::text as slug)
select * from g;
update public.dishes x set dietary_status = jsonb_set(jsonb_set(coalesce(x.dietary_status, '{}'::jsonb),
    '{contains}', coalesce(x.dietary_status->'contains', '{}'::jsonb)
      || case when a.pork then '{"pork":"yes"}'::jsonb else '{}'::jsonb end
      || case when a.beef then '{"beef":"yes"}'::jsonb else '{}'::jsonb end
      || case when a.shellfish then '{"crustaceans":"yes"}'::jsonb else '{}'::jsonb end
      || case when a.fish then '{"fish":"yes"}'::jsonb else '{}'::jsonb end),
    '{flags}', coalesce(x.dietary_status->'flags', '{}'::jsonb) || '{"vegetarian":"no","vegan":"no"}'::jsonb)
from again a where a.id = x.id;
select slug, count(*) from gone group by 1 order by 1;
select distinct d.name from gone g join public.dishes d on d.id = g.dish_id order by 1 limit 25;
commit;
\echo 'DRINKS FIX 2 DONE'
