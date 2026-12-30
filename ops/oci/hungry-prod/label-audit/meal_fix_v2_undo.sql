-- Undo meal_fix_v2.sql, then publish the catalog. Keeps the backup, renamed, so it can be checked.
\set ON_ERROR_STOP 1
begin;
update dishes d set course = m.old_course, updated_at = now()
from app_private.meal_fix_20261230 m where m.id = d.id and d.course = m.new_course;
alter table app_private.meal_fix_20261230 rename to meal_fix_20261230_undone;
commit;
