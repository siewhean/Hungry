-- Undo category_fix.sql, then publish the catalog. Keeps the backup, renamed, so it can be checked.
\set ON_ERROR_STOP 1
begin;
update dishes d set food_category = f.old_category, updated_at = now()
from app_private.category_fix_20261227 f where f.id = d.id and d.food_category = f.new_category;
alter table app_private.category_fix_20261227 rename to category_fix_20261227_undone;
commit;
