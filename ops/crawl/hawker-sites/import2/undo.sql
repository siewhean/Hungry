-- Hides every website dish (both passes). Then republish.
update dishes set archived_at = now(), updated_at = now() where id in (select id from app_private.site_menu_added_20261218) and archived_at is null;
