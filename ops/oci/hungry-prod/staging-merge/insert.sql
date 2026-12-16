-- Run on live: add the chosen staging dishes as new rows. Existing rows are not touched.
\set ON_ERROR_STOP 1
begin;
insert into dishes (id, venue_id, building_id, name, description, image_url, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, price_checked_at)
select r.id, r.venue_id, v.building_id, btrim(r.name), nullif(btrim(r.description), ''), case when r.image_url ~* '(grab\.com|foodpanda|deliveryhero|dhmedia|googleusercontent|gstatic)' then null else nullif(btrim(r.image_url), '') end, r.price,
       case when r.course in ('Main', 'Side', 'Drink', 'Dessert & bakery') then r.course end,
       coalesce(nullif(r.source_type, ''), 'staging_import'), least(greatest(coalesce(r.source_confidence, 0.7), 0), 1),
       true, r.menu_rights_status, nullif(r.menu_source_url, ''), now(),
       case when r.price_confidence in ('counter_price', 'delivery_price', 'listed_price') then r.price_confidence end,
       false, 'unverified', now()
from app_private.stg_import_rows r
join app_private.stg_import_ids i on i.id = r.id
join venues v on v.id = r.venue_id and v.building_id is not null
where r.price > 0 and r.menu_rights_status in ('operator_owned', 'merchant_owned')
  and not exists (select 1 from dishes d where d.venue_id = r.venue_id and d.archived_at is null and d.price > 0
                  and d.id not in (select id from app_private.stg_import_rows))
on conflict (id) do nothing;
create table if not exists app_private.stg_import_added_20261217 (id text primary key);
insert into app_private.stg_import_added_20261217 select r.id from app_private.stg_import_rows r join dishes d on d.id = r.id on conflict do nothing;
select i.brand, i.source_type, count(*) as dishes, count(distinct d.venue_id) as stalls
from app_private.stg_import_added_20261217 a join dishes d on d.id = a.id join app_private.stg_import_ids i on i.id = a.id
group by 1, 2 order by 3 desc limit 25;
select count(*) as dishes_added, count(distinct d.venue_id) as stalls_with_new_menus
from app_private.stg_import_added_20261217 a join dishes d on d.id = a.id;
commit;
