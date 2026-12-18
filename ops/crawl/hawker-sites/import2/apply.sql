-- Second pass: refreshes the website menus with the better reading. Dishes from the first pass that the
-- better reading no longer finds are hidden (kept in app_private.site_menu_retired_20261218), new ones are
-- added. Only stalls whose menu came from this website work are touched. Does not republish.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.site_menu_retired_20261218 (id text primary key);
insert into app_private.site_menu_retired_20261218
select d.id from dishes d join app_private.site_menu_added_20261218 a on a.id = d.id
where d.archived_at is null and d.id not in (select dish_id from app_private.site_menu_plan_20261218)
on conflict do nothing;
update dishes set archived_at = now(), updated_at = now()
where id in (select id from app_private.site_menu_retired_20261218) and archived_at is null;
insert into dishes (id, venue_id, building_id, name, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, price_checked_at)
select p.dish_id, p.venue_id, p.building_id, btrim(p.name), p.price, app_private.menu_photo_course(p.name, p.price),
       'firecrawl_official', 0.8, true, 'merchant_owned', p.source_url, now(), 'listed_price', false, 'unverified', now()
from app_private.site_menu_plan_20261218 p
on conflict (id) do nothing;
insert into app_private.site_menu_added_20261218 select p.dish_id from app_private.site_menu_plan_20261218 p join dishes d on d.id = p.dish_id on conflict do nothing;
select (select count(*) from app_private.site_menu_retired_20261218) as hidden_from_first_pass,
       count(*) filter (where d.archived_at is null) as website_dishes_now, count(distinct d.venue_id) filter (where d.archived_at is null) as stalls
from app_private.site_menu_added_20261218 a join dishes d on d.id = a.id;
commit;
