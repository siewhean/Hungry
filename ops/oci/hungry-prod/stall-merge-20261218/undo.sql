-- Puts the folded stall records back with their dishes and stall signals.
\set ON_ERROR_STOP 1
begin;
insert into venues select * from app_private.stall_merge_venues_backup_20261218 b
where b.id in (select fold_id from app_private.stall_merge_map_20261218) on conflict (id) do nothing;
update venues k set logo_url = b.logo_url, website_url = b.website_url, unit_number = b.unit_number, updated_at = now()
from app_private.stall_merge_venues_backup_20261218 b where b.id = k.id and k.id in (select keep_id from app_private.stall_merge_map_20261218);
update dishes d set venue_id = b.old_venue_id, archived_at = b.old_archived_at, menu_approved_for_display = b.old_approved, updated_at = now()
from app_private.stall_merge_dishes_backup_20261218 b where b.dish_id = d.id;
delete from user_stall_affinities a using app_private.stall_merge_map_20261218 m
where a.venue_id = m.keep_id and a.user_id in (select user_id from app_private.stall_merge_affinity_backup_20261218);
insert into user_stall_affinities select * from app_private.stall_merge_affinity_backup_20261218;
commit;
