-- Copies the planned menus onto the empty chain outlets. Records the ids in app_private.chain_menu_shared
-- for undo. Does not republish.
\set ON_ERROR_STOP 1
begin;
create table if not exists app_private.chain_menu_shared (id text primary key, added_at timestamptz default now());
insert into dishes (id, venue_id, building_id, name, description, image_url, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, media_source_url, price_checked_at, updated_at)
select p.dish_id, p.venue_id, p.building_id, d.name, d.description, d.image_url, d.price, d.course, 'chain_menu_share',
       least(coalesce(d.source_confidence, 0.7), 0.7), true, d.menu_rights_status, d.menu_source_url, d.menu_verified_at,
       d.price_confidence, d.media_approved_for_display, d.media_rights_status, d.media_source_url, d.price_checked_at, now()
from app_private.chain_menu_share_plan p join dishes d on d.id = p.from_dish
where not exists (select 1 from dishes x where x.venue_id = p.venue_id and x.archived_at is null and x.price > 0 and x.id not in (select dish_id from app_private.chain_menu_share_plan))
on conflict (id) do nothing;
insert into app_private.chain_menu_shared (id)
select p.dish_id from app_private.chain_menu_share_plan p join dishes d on d.id = p.dish_id on conflict do nothing;
select count(*) as dishes_added, count(distinct d.venue_id) as outlets
from app_private.chain_menu_share_plan p join dishes d on d.id = p.dish_id and d.source_type = 'chain_menu_share';
commit;
