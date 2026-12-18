-- Makes every Tori-Q stall's website menu match tori-q.com/menu as read on Dec 18 2026.
-- Hides website dishes that are not on the page or have the wrong price, adds the missing ones.
-- Only touches dishes added by the website menu work. Does not republish.
\set ON_ERROR_STOP 1
\pset footer off
begin;
create temp table tq_menu (name text, price numeric, add_ok boolean) on commit drop;
insert into tq_menu values
 ('Chicken',1.60,true),('Pork',1.70,true),('Chicken Ball',1.80,true),('Chicken Fillet',1.70,true),
 ('Chicken Skin',1.80,true),('Tontoro Pork',1.90,true),('Pork with Asparagus',2.80,true),
 ('Chicken with Green Pepper',1.70,true),('Chicken with Leek',1.60,true),('Quail Egg',1.50,true),
 ('Nitamago (Japanese Braised Egg)',1.50,true),('Super Jumbo Sausage',1.90,true),('Smoked Cheese Sausage',1.80,true),
 ('Chicken with Onion',1.70,true),('Unagi',3.80,true),('Tako Sausage',1.60,true),
 ('Chicken Karaage',1.80,true),('Piri-Kara Karaage',1.80,true),('Mini Hashed Potato',1.50,true),
 ('Crispy Karaage',1.80,true),('Deep Fried Prawn',1.80,true),('Deep Fried Siew Mai',1.90,true),
 ('Chicken Gyoza',1.60,true),('Crunchy Karaage',1.80,true),('Golden Chicken Gyoza',1.80,true),
 ('Bento A',8.90,true),('Bento B',8.90,true),('Bento C',8.40,true),
 ('Curry Rice',6.90,false),('Ebi Curry Rice',10.50,false),('Karaage Curry Rice',10.50,false),
 ('Miso Soup',1.60,true),('Curry Cup',3.90,true),('Rice',3.50,true),('Hot Tea',1.20,true),
 ('Bottled Drinks',2.80,true),('Can Drinks & Bottled Mineral Water',2.20,true);
create temp table tq_v on commit drop as
select distinct d.venue_id, v.building_id, v.name
from app_private.site_menu_added_20261218 a join dishes d on d.id = a.id join venues v on v.id = d.venue_id
where regexp_replace(lower(split_part(split_part(v.website_url, '://', 2), '/', 1)), '^www\.', '') = 'tori-q.com';
\echo '== Tori-Q stalls with website menus'
select count(*) as stalls from tq_v;
create table if not exists app_private.toriq_fix_hidden_20261218 (id text primary key);
create table if not exists app_private.toriq_fix_added_20261218 (id text primary key);
insert into app_private.toriq_fix_hidden_20261218
select d.id from dishes d join app_private.site_menu_added_20261218 a on a.id = d.id
where d.venue_id in (select venue_id from tq_v) and d.archived_at is null
  and not exists (select 1 from tq_menu m
                  where regexp_replace(lower(m.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(d.name), '[^a-z0-9]', '', 'g')
                    and m.price = d.price)
on conflict do nothing;
update dishes set archived_at = now(), updated_at = now()
where id in (select id from app_private.toriq_fix_hidden_20261218) and archived_at is null;
create temp table tq_new on commit drop as
select 'dsh-site-' || md5(v.venue_id || '|' || lower(m.name) || '|' || m.price::text) as id, v.venue_id, v.building_id, m.name, m.price
from tq_v v cross join tq_menu m
where m.add_ok and not exists (
  select 1 from dishes d where d.venue_id = v.venue_id and d.archived_at is null
    and regexp_replace(lower(d.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(m.name), '[^a-z0-9]', '', 'g')
    and d.price = m.price);
insert into dishes (id, venue_id, building_id, name, price, course, source_type, source_confidence,
                    menu_approved_for_display, menu_rights_status, menu_source_url, menu_verified_at, price_confidence,
                    media_approved_for_display, media_rights_status, price_checked_at)
select n.id, n.venue_id, n.building_id, n.name, n.price, app_private.menu_photo_course(n.name, n.price),
       'firecrawl_official', 0.9, true, 'merchant_owned', 'https://www.tori-q.com/menu', now(), 'listed_price', false, 'unverified', now()
from tq_new n
on conflict (id) do update set archived_at = null, price = excluded.price, updated_at = now();
insert into app_private.toriq_fix_added_20261218 select id from tq_new on conflict do nothing;
insert into app_private.site_menu_added_20261218 select id from tq_new on conflict do nothing;
\echo '== result'
select (select count(*) from app_private.toriq_fix_hidden_20261218) as hidden,
       (select count(*) from tq_new) as added;
\echo '== menu now at one stall'
select d.name, d.price from dishes d
where d.venue_id = (select venue_id from tq_v order by name limit 1) and d.archived_at is null and d.price > 0
order by d.name;
commit;
