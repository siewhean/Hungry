\set ON_ERROR_STOP 1
begin;
update dishes set archived_at = now(), updated_at = now() where id in (select id from app_private.site_menu_added_crawl5) and archived_at is null;
commit;
