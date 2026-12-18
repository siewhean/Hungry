-- Puts the menu numbers back on the dish names changed by dish_numbers_apply.sql, then publishes.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
update public.dishes d set name = b.old_name from app_private.dish_number_backup_20261218 b where d.id = b.id;
commit;
select public.catalog_raw_publish_release(null, null);
\echo 'DISH NUMBERS PUT BACK AND PUBLISHED'
