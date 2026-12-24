-- Follow-up to tags_apply.sql (Dec 16): give drinks back any tag that the check removed. Drinks lost
-- tags only through Chinese characters that look like meat or seafood (红牛 Red Bull, 川贝 a herb).
\set ON_ERROR_STOP on
begin;
create temp table restored as
with r as (
  insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
  select b.dish_id, b.dietary_flag_id
  from app_private.dish_flags_backup_20261216 b
  join public.dishes d on d.id = b.dish_id
  where d.food_category = 'Drinks'
    and not exists (select 1 from public.dish_dietary_flags x where x.dish_id = b.dish_id and x.dietary_flag_id = b.dietary_flag_id)
  returning dish_id)
select distinct dish_id from r;
update public.dishes d set dietary_status = jsonb_set(jsonb_set(jsonb_set(
    coalesce(d.dietary_status, '{}'::jsonb),
    '{contains}', coalesce(b.dietary_status->'contains', '{}'::jsonb)),
    '{flags,vegetarian}', coalesce(b.dietary_status->'flags'->'vegetarian', '"unknown"'::jsonb)),
    '{flags,vegan}', coalesce(b.dietary_status->'flags'->'vegan', '"unknown"'::jsonb))
from app_private.dish_tags_backup_20261216 b
where b.id = d.id and d.id in (select dish_id from restored);
select count(*) as drinks_restored from restored;
select d.name from public.dishes d where d.id in (select dish_id from restored) order by 1 limit 20;
commit;
\echo 'DRINKS FIXED'
