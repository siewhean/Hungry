-- Puts each moved dish back in its old category, from the Dec 16 backup.
\set ON_ERROR_STOP on
begin;
update public.dishes d set food_category = b.food_category, food_type = b.food_type
from app_private.dish_category_backup_20261216 b where b.id = d.id;
commit;
\echo 'CATEGORY ROLLED BACK'
