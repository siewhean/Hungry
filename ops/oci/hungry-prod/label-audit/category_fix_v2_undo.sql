-- Undo category_fix_v2.sql, then publish the catalog. Keeps the backup, renamed, so it can be checked.
\set ON_ERROR_STOP 1
begin;
update dishes d set food_category = f.old_category, updated_at = now()
from app_private.category_fix_20261230 f where f.id = d.id and d.food_category is not distinct from f.new_category;
alter table app_private.category_fix_20261230 rename to category_fix_20261230_undone;
commit;
