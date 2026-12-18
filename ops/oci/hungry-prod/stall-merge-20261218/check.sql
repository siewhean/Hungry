-- Read only. Finds places where one brand is saved as two or more stall records, such as "Tori-Q" and
-- "Tori Q - White Sands" in the same mall.
\set ON_ERROR_STOP 1
\pset footer off
create temp table k as
select v.id, v.name, v.building_id, b.name as place, v.unit_number,
  (select count(*) from dishes d where d.venue_id = v.id and d.archived_at is null and d.price > 0) as dishes,
  regexp_replace(lower(translate(split_part(split_part(split_part(split_part(split_part(v.name, ' - ', 1), ' @ ', 1), ' | ', 1), ' (', 1), ' – ', 1),
      'éèêëáàâäíìîïóòôöúùûüçñ’''', 'eeeeaaaaiiiioooouuuucn  ')), '[^a-z0-9]+', '', 'g') as brand_key,
  regexp_replace(lower(coalesce(b.name, '')), '[^a-z0-9]+', '', 'g') as place_key
from venues v join buildings b on b.id = v.building_id;
-- take the place's own name off the end too ("Tori Q White Sands" -> "toriq")
update k set brand_key = left(brand_key, length(brand_key) - length(place_key))
where length(place_key) >= 4 and brand_key like '%' || place_key and length(brand_key) - length(place_key) >= 3;
create temp table g as
select building_id, brand_key, count(*) n, sum(dishes) dishes, count(*) filter (where dishes = 0) empty,
       count(distinct coalesce(nullif(unit_number, ''), id)) units
from k where length(brand_key) >= 3 and brand_key !~ '^(sfalicensedstall|stall|drinks?|foodstall|mixedrice|economicrice|chickenrice|cookedfood|fruits?|kopi|coffee)$'
group by 1, 2 having count(*) > 1;
\echo '== places where one brand has more than one stall record'
select count(*) groups, sum(n) records, count(*) filter (where units < n) same_unit_number,
       count(*) filter (where empty > 0 and dishes > 0) one_has_menu_other_empty
from g;
\echo '== Tori-Q'
select k.place, k.name, k.unit_number, k.dishes from k join g using (building_id, brand_key)
where k.brand_key like 'tori%' order by 1, 2;
\echo '== examples (one with a menu, one empty)'
select k.place, k.name, coalesce(k.unit_number, '') unit, k.dishes
from k join (select * from g where empty > 0 and dishes > 0 order by n desc, building_id limit 25) g2 using (building_id, brand_key)
order by k.place, k.brand_key, k.dishes desc;
\echo '== brands with the most double records'
select min(k.name) example, count(distinct g.building_id) places, sum(g.n) records
from g join k using (building_id, brand_key) group by g.brand_key order by 2 desc limit 25;
