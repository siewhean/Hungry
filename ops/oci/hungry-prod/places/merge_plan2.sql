-- Builds merge_plan for the second place merge. The first merge folded records with the same postal
-- code. This one catches what that missed:
--   same_street_address: the same house number and street saved under different postal codes
--     (typos, or a bad postal code like Northpoint City at 752106). Folds when the names match, one
--     name is address-style, or the folded record has fewer than 3 stalls.
--   same_name_nearby: the same place name where every record of that name is within about 400 m,
--     like a mall with two postal codes (Northpoint City North and South wings). Names used by
--     chains or in many places (Kopitiam, Mall, Food Court) never match, because their records are
--     far apart or the name is on the skip list.
-- A place in the launch zone list is always the one kept; a group with two of them is skipped.
create temp table bld on commit drop as
select b.id, b.name, b.postal_code, b.latitude lat, b.longitude lng,
       (select count(*) from public.venues v where v.building_id = b.id) n,
       exists (select 1 from public.launch_zone_places l where l.building_id = b.id) lz,
       lower(regexp_replace(coalesce(b.name, ''), '[^a-zA-Z0-9]', '', 'g')) nn,
       case when split_part(coalesce(b.address, ''), ',', 1) ~ '^\s*\d'
            then lower(regexp_replace(split_part(b.address, ',', 1), '[^a-zA-Z0-9]', '', 'g')) end ak,
       (coalesce(b.name, '') ~* '^(singapore\s|postal code|blk\s|block\s|\d)'
        or coalesce(b.name, '') ~* '(\smr\d|\ylevel\y|\ystorey\y|#\d)'
        or nullif(trim(b.name), '') is null) addr_like
from public.buildings b;

create temp table live on commit drop as select * from bld where n > 0;

create temp table r2rank on commit drop as
select l.*, row_number() over (partition by ak order by lz desc, (n >= 3) desc, addr_like, n desc, id) rk
from live l
where ak is not null
  and ak in (select ak from live where ak is not null group by ak
             having count(*) > 1 and count(*) filter (where lz) <= 1);

create temp table r2 on commit drop as
select d.id dup_id, c.id canon
from r2rank d join r2rank c on c.ak = d.ak and c.rk = 1
where d.rk > 1 and (d.nn = c.nn or d.addr_like or d.n < 3 or c.addr_like);

create temp table surv on commit drop as select * from live where id not in (select dup_id from r2);

create temp table r1rank on commit drop as
select s.*, row_number() over (partition by s.nn order by lz desc, n desc, addr_like, id) rk
from surv s
where s.nn in (
  select nn from surv
  where length(nn) >= 4
    and nn not in ('mall', 'communitycentre', 'foodcourt', 'coffeeshop', 'kopitiam', 'hawkercentre',
                   'marketandfoodcentre', 'foodcentre', 'canteen', 'eatinghouse', 'restaurant')
  group by nn
  having count(*) > 1 and count(*) filter (where lz) <= 1
     and 111320 * sqrt(power(max(lat) - min(lat), 2) + power((max(lng) - min(lng)) * cos(radians(avg(lat))), 2)) < 400);

create temp table r1 on commit drop as
select d.id dup_id, c.id canon from r1rank d join r1rank c on c.nn = d.nn and c.rk = 1 where d.rk > 1;

create temp table merge_plan on commit drop as
select p.dup_id, p.canonical_id, p.reason, d.n dup_stalls, k.n kept_stalls, d.name dup_name, d.postal_code dup_postal,
       k.name kept_name, k.postal_code kept_postal
from (
  select dup_id, canon canonical_id, 'same_name_nearby' reason from r1
  union all
  select r2.dup_id, coalesce(r1.canon, r2.canon), 'same_street_address' from r2 left join r1 on r1.dup_id = r2.canon
) p
join bld d on d.id = p.dup_id
join bld k on k.id = p.canonical_id;
