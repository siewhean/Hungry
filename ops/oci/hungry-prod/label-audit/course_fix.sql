-- Hungry course fix (prepared Dec 27 2026, NOT run). Fixes dishes marked "Main" that are filed
-- under Drinks or Bakery & Desserts (85,063 in the Dec 27 label check), so Home stops treating
-- drinks and cakes as meals. Food that is misfiled under Drinks (rice, noodles, chicken...) is left alone.
-- Trial (changes nothing): psql ... -v mode=trial < course_fix.sql
-- Apply (keeps the change): psql ... -v mode=apply < course_fix.sql, then publish the catalog.
-- Undo: course_fix_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '15min';
begin;
create table if not exists app_private.course_fix_20261227 (id text primary key, old_course text, new_course text);
insert into app_private.course_fix_20261227
select d.id, d.course,
       case when d.food_category = 'Drinks' then 'Drink' else 'Dessert & bakery' end
from dishes d
where d.archived_at is null and d.course = 'Main'
  and (d.food_category = 'Bakery & Desserts'
       or (d.food_category = 'Drinks'
           and lower(d.name || ' ' || coalesce(d.description, '')) !~ '\m(rice|noodles?|mee|chicken|fish|burger|pasta|prata|nasi|laksa|soup)\M'))
on conflict (id) do nothing;
update dishes d set course = f.new_course, updated_at = now()
from app_private.course_fix_20261227 f where f.id = d.id and d.course = 'Main';
\echo == changed, by new course
select new_course, count(*) from app_private.course_fix_20261227 group by 1;
\echo == sample
select d.name, f.old_course, d.course, d.food_category from app_private.course_fix_20261227 f join dishes d on d.id = f.id order by random() limit 15;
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
