-- Adds the planned website menu items as dishes. New rows only; photos none. Does not republish.
\set ON_ERROR_STOP 1
begin;
insert into dishes (id, venue_id, building_id, name, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, price_checked_at)
select p.dish_id, p.venue_id, p.building_id, btrim(p.name), p.price, app_private.menu_photo_course(p.name, p.price),
       'firecrawl_official', 0.8, true, 'merchant_owned', p.source_url, now(), 'listed_price', false, 'unverified', now()
from app_private.site_menu_plan_20261218 p
where not exists (select 1 from dishes d where d.venue_id = p.venue_id and d.archived_at is null and d.price > 0
                  and d.id not in (select dish_id from app_private.site_menu_plan_20261218))
on conflict (id) do nothing;
create table if not exists app_private.site_menu_added_20261218 (id text primary key);
insert into app_private.site_menu_added_20261218 select p.dish_id from app_private.site_menu_plan_20261218 p join dishes d on d.id = p.dish_id on conflict do nothing;
select count(*) dishes_added, count(distinct d.venue_id) stalls from app_private.site_menu_added_20261218 a join dishes d on d.id = a.id;
commit;
