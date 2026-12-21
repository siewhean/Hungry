-- Hides the Heng Kee group (braised duck) website menu that was added to 9 unrelated stalls that are only
-- called "Heng Kee". Undo: set archived_at back to null for the ids in app_private.hengkee_fix_20261221.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.hengkee_fix_20261221 (id text primary key);
insert into app_private.hengkee_fix_20261221
select d.id from dishes d join app_private.site_menu_added_crawl5 a on a.id = d.id
where d.menu_source_url like '%hengkeegroup.com.sg%' and d.archived_at is null on conflict do nothing;
update dishes set archived_at = now(), menu_approved_for_display = false, updated_at = now()
where id in (select id from app_private.hengkee_fix_20261221) and archived_at is null;
select count(*) as dishes_hidden, count(distinct venue_id) as stalls from dishes where id in (select id from app_private.hengkee_fix_20261221);
commit;
