-- Puts back what hide_copied.sql hid, then publish.
\set ON_ERROR_STOP 1
begin;
delete from app_private.catalog_excluded_venues e using app_private.copied_stalls_hidden_20270102 h where e.venue_id = h.id and e.reason = 'manual';
update public.dishes d set archived_at = c.old_archived_at, menu_approved_for_display = c.old_approved, updated_at = now() from app_private.copied_dishes_hidden_20270102 c where c.id = d.id;
drop table app_private.copied_stalls_hidden_20270102, app_private.copied_dishes_hidden_20270102;
commit;
