-- Plan only. Works out which stall records are the same outlet saved twice (same place, same brand,
-- same unit or no unit given) and which record each would fold into. Writes the plan to
-- app_private.stall_merge_plan_20261218; changes nothing the app reads.
\set ON_ERROR_STOP 1
\pset footer off
create temp table k as
select v.id, v.name, v.building_id, b.name as place, nullif(v.unit_number, '') unit,
  upper(regexp_replace(split_part(split_part(coalesce(v.unit_number, ''), ',', 1), '/', 1), '[^0-9A-Za-z]', '', 'g')) as unit1,
  (select count(*) from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0) as dishes,
  v.logo_url is not null as has_logo,
  regexp_replace(lower(translate(v.name, 'éèêëáàâäíìîïóòôöúùûüçñ', 'eeeeaaaaiiiioooouuuucn')), '[^a-z0-9]+', '', 'g') as full_key,
  regexp_replace(lower(translate(split_part(split_part(split_part(split_part(split_part(v.name, ' - ', 1), ' @ ', 1), ' | ', 1), ' (', 1), ' – ', 1),
      'éèêëáàâäíìîïóòôöúùûüçñ', 'eeeeaaaaiiiioooouuuucn')), '[^a-z0-9]+', '', 'g') as head_key,
  regexp_replace(lower(coalesce(b.name, '')), '[^a-z0-9]+', '', 'g') as place_key
from venues v join buildings b on b.id = v.building_id;
-- the place's own name and filler words are not part of the brand
update k set full_key = replace(replace(full_key, place_key, ''), 'singapore', '') where length(place_key) >= 4;
update k set full_key = regexp_replace(full_key, '(pteltd|sg)$', '');
-- a name like "Brand - Place" or "Brand @ Place" counts as Brand; "SG Hawker - Curry Rice" does not
alter table k add column ckey text;
update k set ckey = case when length(head_key) >= 3 and (full_key = head_key or full_key like head_key || '%' and length(place_key) >= 4
                                                          and position(substr(full_key, length(head_key) + 1) in place_key) > 0)
                         then head_key else full_key end;
-- "Tori Waterway Point" and "Tori-Q" at the same unit: the shorter name stands for the longer one
update k set ckey = s.ckey from k s
where s.building_id = k.building_id and s.unit1 <> '' and s.unit1 = k.unit1 and s.id <> k.id
  and length(s.ckey) >= 4 and k.ckey <> s.ckey and k.ckey like s.ckey || '%';
create temp table grp as
select building_id, ckey, count(*) n, count(distinct nullif(unit1, '')) units
from k
where length(ckey) >= 3
  and ckey !~ '^(sfalicensed|stall|foodstall|drinks?(stall)?|mixedrice|economicrice|chickenrice|cookedfood|fruits?|kopi|coffee|koufu|kopitiam|foodrepublic|foodjunction|foodopera|kimly|sghawker|feisiong|foodcourt|hawker|canteen|eatinghouse|coffeeshop)'
group by 1, 2 having count(*) > 1;
drop table if exists app_private.stall_merge_plan_20261218;
create table app_private.stall_merge_plan_20261218 as
select k.id as fold_id, first_value(k.id) over w as keep_id, k.building_id, k.ckey, k.name, k.unit, k.dishes, g.units
from k join grp g using (building_id, ckey)
window w as (partition by k.building_id, k.ckey order by k.dishes desc, (k.unit is not null) desc, k.has_logo desc, length(k.name), k.id);
\echo '== same outlet saved more than once (one unit or no unit given): would be folded'
select count(distinct (building_id, ckey)) places, count(*) filter (where fold_id <> keep_id) records_to_fold,
       count(*) filter (where fold_id <> keep_id and dishes > 0) folded_records_with_menu
from app_private.stall_merge_plan_20261218 where units <= 1;
\echo '== same brand at different units in one place: left alone, for you to look at'
select count(distinct (building_id, ckey)) places, count(*) records from app_private.stall_merge_plan_20261218 where units > 1;
\echo '== Tori'
select b.name place, p.name, p.unit, p.dishes, case when p.fold_id = p.keep_id then 'keep' else 'fold' end as action
from app_private.stall_merge_plan_20261218 p join buildings b on b.id = p.building_id
where p.ckey like 'tori%' order by 1, 5 desc, 2;
\echo '== sample of folds'
select b.name place, p.name, coalesce(p.unit, '') unit, p.dishes, case when p.fold_id = p.keep_id then 'keep' else 'fold' end as action
from app_private.stall_merge_plan_20261218 p join buildings b on b.id = p.building_id
where p.units <= 1 and (p.building_id, p.ckey) in (select building_id, ckey from app_private.stall_merge_plan_20261218 where units <= 1 order by md5(ckey) limit 20)
order by 1, p.ckey, 5 desc;
