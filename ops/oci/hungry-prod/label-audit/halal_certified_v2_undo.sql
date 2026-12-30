-- Undo halal_certified_v2.sql, then publish the catalog. Keeps the backups, renamed, so they can be checked.
\set ON_ERROR_STOP 1
begin;
update public.venues v set dietary_tags = b.dietary_tags from app_private.halal_fix2_venues_20261231 b where b.id = v.id;
update public.dishes d set dietary_status = b.dietary_status, updated_at = now() from app_private.halal_fix2_dishes_20261231 b where b.id = d.id;
delete from public.dish_dietary_flags f using app_private.halal_fix2_flags_added_20261231 a
where f.dish_id = a.dish_id and f.dietary_flag_id = a.dietary_flag_id;
insert into public.dish_dietary_flags select * from app_private.halal_fix2_flags_removed_20261231 on conflict do nothing;
alter table app_private.halal_fix2_venues_20261231 rename to halal_fix2_venues_20261231_undone;
alter table app_private.halal_fix2_dishes_20261231 rename to halal_fix2_dishes_20261231_undone;
alter table app_private.halal_fix2_flags_removed_20261231 rename to halal_fix2_flags_removed_20261231_undone;
alter table app_private.halal_fix2_flags_added_20261231 rename to halal_fix2_flags_added_20261231_undone;
commit;
