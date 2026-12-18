-- Adds the new website menus to stalls that had no priced menu. Records the ids in
-- app_private.site_menu_added_20261218 (so the photo step and undo find them) and
-- app_private.site_menu_added_crawl3. Does not republish.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.site_menu_added_crawl3 (id text primary key);
insert into dishes (id, venue_id, building_id, name, description, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, price_checked_at)
select p.dish_id, p.venue_id, p.building_id, btrim(p.name), p.description, p.price, app_private.menu_photo_course(p.name, p.price),
       'firecrawl_official', 0.8, true, 'merchant_owned', p.source_url, now(), 'listed_price', false, 'unverified', now()
from app_private.site_menu_plan_crawl3 p
on conflict (id) do nothing;
insert into app_private.site_menu_added_crawl3 select p.dish_id from app_private.site_menu_plan_crawl3 p join dishes d on d.id = p.dish_id on conflict do nothing;
insert into app_private.site_menu_added_20261218 select id from app_private.site_menu_added_crawl3 on conflict do nothing;
select count(*) as dishes_added, count(distinct d.venue_id) as stalls, count(d.description) as with_description
from app_private.site_menu_added_crawl3 a join dishes d on d.id = a.id;
commit;
