-- Undo meal_fix.sql, then publish the catalog. Keeps the backup table so it can be checked; drop it after.
\set ON_ERROR_STOP 1
begin;
update dishes d set course = m.old_course, updated_at = now()
from app_private.meal_fix_20261227 m where m.id = d.id and d.course = m.new_course;
alter table app_private.meal_fix_20261227 rename to meal_fix_20261227_undone;
commit;
