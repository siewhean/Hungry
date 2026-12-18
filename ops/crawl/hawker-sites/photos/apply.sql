-- Shows each official website's own dish photo on the dishes that came from that website's menu.
-- Only dishes added by the website menu work are touched. Backup app_private.site_photo_backup_20261218,
-- undo with undo.sql. Does not republish.
\set ON_ERROR_STOP 1
\pset footer off
begin;
create temp table sp (host text, name text, price numeric, url text, page text) on commit drop;
\copy sp from '/tmp/sitephoto_ok.tsv'
create temp table sp_match on commit drop as
select distinct on (d.id) d.id, s.url, s.page, s.host
from sp s
join venues v on regexp_replace(lower(split_part(split_part(v.website_url, '://', 2), '/', 1)), '^www\.', '') = s.host
join dishes d on d.venue_id = v.id and d.archived_at is null
  and regexp_replace(lower(d.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(s.name), '[^a-z0-9]', '', 'g')
  and d.price = s.price
join app_private.site_menu_added_20261218 a on a.id = d.id
where s.url like 'https://%' and not public.catalog_url_is_delivery_app(s.url)
order by d.id, s.url;
create table if not exists app_private.site_photo_backup_20261218 (
  id text primary key, old_image_url text, old_media_source_url text, old_status text, old_approved boolean);
insert into app_private.site_photo_backup_20261218
select d.id, d.image_url, d.media_source_url, d.media_rights_status, d.media_approved_for_display
from dishes d join sp_match m on m.id = d.id
on conflict (id) do nothing;
update dishes d set image_url = m.url, media_source_url = m.page, media_rights_status = 'brand_official',
       media_approved_for_display = true, updated_at = now()
from sp_match m where m.id = d.id;
\echo '== photos added, by website'
select host, count(*) as dishes from sp_match group by 1 order by 2 desc limit 40;
\echo '== totals'
select count(*) as dishes_with_new_photo, count(distinct d.venue_id) as stalls
from sp_match m join dishes d on d.id = m.id;
commit;
