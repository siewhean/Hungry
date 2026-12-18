-- Plan only. Finds chain outlets that still have no priced menu while another outlet of the same brand
-- has an official menu, and works out the menu each would get. Writes app_private.chain_menu_share_plan;
-- changes nothing the app reads. Safe to run again after every new crawl.
\set ON_ERROR_STOP 1
\pset footer off
create temp table k as
select v.id, v.name, v.building_id,
  regexp_replace(lower(split_part(split_part(coalesce(v.website_url, ''), '://', 2), '/', 1)), '^www\.', '') as host,
  regexp_replace(lower(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g') as full_key,
  regexp_replace(lower(translate(split_part(split_part(split_part(split_part(split_part(v.name, ' - ', 1), ' @ ', 1), ' | ', 1), ' (', 1), ' – ', 1),
      'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g') as head_key,
  regexp_replace(lower(coalesce(b.name, '')), '[^a-z0-9]+', '', 'g') as place_key,
  -- the name up to a street number, so "Kopi & Tarts 678A Woodlands Ave 6" counts as Kopi & Tarts
  regexp_replace(lower(translate(substring(v.name from '^([^0-9]{5,}?)\s+#?[0-9]'), 'éèêëáàâäíìîïóòôöúùûüçñ’', 'eeeeaaaaiiiioooouuuucn''')), '[^a-z0-9]+', '', 'g') as num_key
from venues v join buildings b on b.id = v.building_id;
update k set full_key = replace(replace(full_key, place_key, ''), 'singapore', '') where length(place_key) >= 4;
update k set full_key = regexp_replace(full_key, '(pteltd|sg)$', '');
alter table k add column ckey text;
update k set ckey = case
  when name ~ '( - | @ | \| | \(| – )' and length(head_key) >= 4 then head_key
  when length(num_key) >= 4 then num_key
  else full_key end;
-- generic hawker names are not brands
delete from k where length(ckey) < 4
  or ckey ~ '^(sfalicensed|stall|foodstall|drinks?(stall)?|beverages?|mixedrice|economicrice|chickenrice|cookedfood|fruits?|juice|kopi|coffee|koufu|kopitiam|foodrepublic|foodjunction|foodopera|kimly|sghawker|feisiong|foodcourt|hawker|canteen|eatinghouse|coffeeshop|westernfood|zichar|tzechar|noodles?|fishsoup|duckrice|bakkutteh|yongtaufoo|nasilemak|prata|dimsum|bbq|seafood|vegetarian|indianfood|malayfood|chinesefood|thaifood|japanesefood|koreanfood|wantonmee|hokkienmee|laksa|satay|minced|porridge|desserts?|bakery|cafe|restaurant)';
-- a brand counts only when one of its outlets lists the brand's own website
create temp table brand as
select distinct ckey from (
  select ckey, replace(regexp_replace(regexp_replace(host, '\.(com\.sg|com|sg|net|co|biz|org|com\.my|com\.cn|restaurant|website|app|coffee)$', ''), '^.*\.', ''), '-', '') tok
  from k where host <> '') t
where length(tok) >= 4 and (ckey like '%' || left(tok, 5) || '%' or ckey like '%' || left(replace(tok, 'and', ''), 5) || '%');
-- official menus only: approved, priced, owner or operator menus, never a delivery app
create temp table good as
select d.* from dishes d join k on k.id = d.venue_id join brand using (ckey)
where d.archived_at is null and d.price > 0 and d.menu_approved_for_display
  and d.menu_rights_status in ('merchant_owned', 'operator_owned')
  and not public.catalog_url_is_delivery_app(coalesce(d.menu_source_url, ''));
create temp table donor as
select distinct on (k.ckey) k.ckey, k.id as donor_id, k.name as donor_name, x.n
from k join (select venue_id, count(distinct (lower(name), price)) n from good group by 1) x on x.venue_id = k.id
where x.n >= 3
order by k.ckey, x.n desc, k.id;
create temp table target as
select k.id, k.name, k.building_id, k.ckey from k join donor using (ckey)
where k.id <> donor.donor_id
  and not exists (select 1 from dishes d where d.venue_id = k.id and d.archived_at is null and d.price > 0);
drop table if exists app_private.chain_menu_share_plan;
create table app_private.chain_menu_share_plan as
select distinct on (t.id, lower(g.name), g.price)
  'dsh-chain-' || md5(t.id || '|' || lower(g.name) || '|' || g.price::text) as dish_id,
  t.id as venue_id, t.building_id, t.name as stall, dn.donor_id, dn.donor_name, t.ckey, g.id as from_dish
from target t join donor dn using (ckey) join good g on g.venue_id = dn.donor_id
order by t.id, lower(g.name), g.price, g.id;
\echo '== chain outlets that would get the menu of another outlet'
select count(distinct venue_id) outlets, count(*) dishes, count(distinct ckey) brands from app_private.chain_menu_share_plan;
\echo '== by brand'
select ckey brand, min(donor_name) menu_from, count(distinct venue_id) outlets, count(*) / count(distinct venue_id) dishes_each,
       (array_agg(distinct stall))[1:2] examples
from app_private.chain_menu_share_plan group by 1 order by 3 desc, 1 limit 40;
