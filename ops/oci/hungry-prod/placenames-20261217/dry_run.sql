-- Read only: shows what fix_place_names.sql would do. Changes nothing. Run: psql -f dry_run.sql
begin;
\i names_map.sql
select k.postal_code, g.old_name, k.new_name, g.stalls,
       case when g.building_id = k.keep_id then 'rename' else 'fold in' end action
from keeper k join grp g using (postal_code)
where g.building_id = k.keep_id or g.stalls > 0
order by k.postal_code, action desc, g.stalls desc;
select count(*) filter (where g.building_id = k.keep_id) places_renamed,
       count(*) filter (where g.building_id <> k.keep_id and g.stalls > 0) records_folded,
       sum(g.stalls) filter (where g.building_id <> k.keep_id) stalls_moving
from keeper k join grp g using (postal_code);
-- Bare-word names left after the fix (should be empty or only places with no stalls):
select b.name, b.postal_code, (select count(*) from public.venues v where v.building_id = b.id) stalls
from public.buildings b
where pg_temp.nk(b.name) in ('shoppingcentre','shoppingcenter','shoppingmall','mall','market','square','plaza',
  'hawkercentre','hawkercenter','foodcentre','foodcourt','mrtstation','thehub','hub','businterchange',
  'communitycentre','communityclub','block','restaurant','coffeeshop','kopitiam','canteen','hdb','level1','b1')
  and b.postal_code not in (select postal_code from keeper)
  and exists (select 1 from public.venues v where v.building_id = b.id)
order by 3 desc;
rollback;
