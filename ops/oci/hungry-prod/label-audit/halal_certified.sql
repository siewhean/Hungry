-- Hungry halal check against the MUIS certified list (prepared Dec 27 2026, NOT run).
-- Certified = the stall matches the MUIS list of certified eating places (list of Nov 19 2026 in
-- muis_data.sql), by postal code and name, with the same rules as the Dec 16 tag check.
-- Unclear = a halal tagged stall with a MUIS place at the same postal code whose name only partly
-- matches. Unclear stalls are listed and left as they are, so a weak name match never removes halal.
-- Not certified = every other stall: halal tag removed, and its dishes marked halal "not_certified"
-- (the app shows "Halal not confirmed"). Dishes with pork, lard or alcohol stay "no".
-- Trial (changes nothing): psql ... -v mode=trial < halal_certified.sql   (run from this folder)
-- Apply: -v mode=apply, then publish. Undo: halal_certified_undo.sql, then publish.
\set ON_ERROR_STOP 1
set statement_timeout = '20min';
begin;

create temp table muis (n text, postal text, sub text);
\ir muis_data.sql

create temp table vnorm as
select id, name, dietary_tags,
       lpad(regexp_replace(coalesce(postal_code, ''), '\D', '', 'g'), 6, '0') as postal,
       trim(regexp_replace(regexp_replace(regexp_replace(lower(name), '\s@\s.*$', ''),
         '\m(pte|ltd|private|limited|singapore|sg|the|restaurant|cafe|café)\M', '', 'g'),
         '[^a-z0-9& ]+', ' ', 'g')) as n
from public.venues;
create index on vnorm (postal);

create temp table pairs as
select m.n as mn, m.postal, v.id as venue_id, v.n as vn, extensions.similarity(m.n, v.n) as sim,
       m.n ~ '^(chicken rice|korean cuisine|western cuisine|western food|malay cuisine|thai cuisine|kiosk|halal section|staff canteen|canteen|cafeteria|carrot cake|mala hot pot|nasi padang|ready to eat corner|pastry counter|atrium|selera|spices|beverages|drinks|fruits|economic rice|mixed rice|food station|indian muslim food|vietnam food|korean food|japanese food|western|malay food|indian food|chinese food|bakery|noodles|prata)$' as generic
from muis m join vnorm v on v.postal = m.postal;

create temp table muis_match as
select distinct on (venue_id) mn, postal, venue_id, sim from pairs
where vn !~ '^(koufu|kopitiam|food republic|foodfare|food junction|food court|kopi ?tiam|makan|hawker|canteen|coffee ?shop|eating house|market|food ?centre|cafeteria)( |$)'
  and ((not generic and (sim >= 0.45 or (least(length(vn), length(mn)) >= 6
         and least(length(vn), length(mn))::numeric / greatest(length(vn), length(mn)) >= 0.5
         and (mn like '%' || vn || '%' or vn like '%' || mn || '%'))))
   or (generic and sim >= 0.9))
order by venue_id, sim desc;

create temp table muis_brands as
with b as (select mn from muis_match where length(mn) >= 4 group by mn having count(*) >= 3)
select b.mn from b join vnorm v on v.n = b.mn or v.n like b.mn || ' %'
left join muis_match mm on mm.venue_id = v.id
group by b.mn having count(*) filter (where mm.venue_id is not null)::numeric / count(*) >= 0.6;

create temp table certified as
select venue_id from muis_match
union select v.id from vnorm v join muis_brands b on v.n = b.mn or v.n like b.mn || ' %';

create temp table unclear as
select distinct p.venue_id from pairs p join vnorm v on v.id = p.venue_id
where 'halal' = any(coalesce(v.dietary_tags, '{}')) and p.sim >= 0.25
  and p.venue_id not in (select venue_id from certified);

create temp table dish_state as
select d.id, d.venue_id,
  case when d.venue_id in (select venue_id from certified) then 'certified'
       when d.venue_id in (select venue_id from unclear) then 'unclear' else 'not_certified' end as stall,
  lower(d.name || ' ' || coalesce(d.description, '')) ~ '\m(pork|bacon|ham|lard|char ?si[eu]w|siew ?yuk|bak kut teh|luncheon|beer|wine|sake|soju|whisk(e)?y|rum|vodka|liqueur)\M'
  and lower(d.name || ' ' || coalesce(d.description, '')) !~ '\m(chicken|turkey|beef) (ham|bacon|luncheon)\M|\mhalal\M|non.?alcoholic|alcohol.free' as pork_or_alcohol
from public.dishes d where d.archived_at is null;

-- Backups
create table if not exists app_private.halal_fix_venues_20261227 as select id, dietary_tags from public.venues;
create table if not exists app_private.halal_fix_status_20261227 as select id, dietary_status from public.dishes where archived_at is null;
create table if not exists app_private.halal_fix_flags_20261227 as
  select ddf.* from public.dish_dietary_flags ddf join public.dietary_flags df on df.id = ddf.dietary_flag_id where df.slug = 'halal';

\echo == stalls
select count(*) filter (where id in (select venue_id from certified)) as certified,
       count(*) filter (where id in (select venue_id from unclear)) as unclear_left_alone,
       count(*) filter (where 'halal' = any(coalesce(dietary_tags,'{}')) and id not in (select venue_id from certified) and id not in (select venue_id from unclear)) as halal_tag_removed,
       count(*) filter (where id in (select venue_id from certified) and not ('halal' = any(coalesce(dietary_tags,'{}')))) as halal_tag_added
from vnorm;
\echo == halal tag removed: biggest names (check these are really not MUIS certified)
select v.name, count(*) as outlets from vnorm v
where 'halal' = any(coalesce(v.dietary_tags,'{}')) and v.id not in (select venue_id from certified) and v.id not in (select venue_id from unclear)
group by 1 order by 2 desc limit 30;
\echo == unclear, left alone (sample)
select v.name, p.mn as muis_name, round(p.sim::numeric, 2) as sim from unclear u join vnorm v on v.id = u.venue_id
join lateral (select mn, sim from pairs where venue_id = u.venue_id order by sim desc limit 1) p on true limit 25;

-- Changes
update public.venues v set dietary_tags = array_append(coalesce(v.dietary_tags, '{}'), 'halal')
where v.id in (select venue_id from certified) and not ('halal' = any(coalesce(v.dietary_tags, '{}')));
update public.venues v set dietary_tags = array_remove(v.dietary_tags, 'halal')
where 'halal' = any(coalesce(v.dietary_tags, '{}')) and v.id not in (select venue_id from certified) and v.id not in (select venue_id from unclear);

with gone as (
  delete from public.dish_dietary_flags ddf using public.dietary_flags df, dish_state s
  where df.id = ddf.dietary_flag_id and df.slug = 'halal' and s.id = ddf.dish_id
    and (s.pork_or_alcohol or s.stall = 'not_certified')
  returning 1)
select count(*) as dish_halal_flags_removed from gone;
with added as (
  insert into public.dish_dietary_flags (dish_id, dietary_flag_id)
  select s.id, df.id from dish_state s cross join public.dietary_flags df
  where df.slug = 'halal' and s.stall = 'certified' and not s.pork_or_alcohol
    and not exists (select 1 from public.dish_dietary_flags x where x.dish_id = s.id and x.dietary_flag_id = df.id)
  returning 1)
select count(*) as dish_halal_flags_added from added;

update public.dishes x set dietary_status = jsonb_set(coalesce(x.dietary_status, '{}'::jsonb), '{flags}',
    coalesce(x.dietary_status->'flags', '{}'::jsonb) || jsonb_build_object('halal',
      case when s.pork_or_alcohol then 'no' when s.stall = 'certified' then 'yes' else 'not_certified' end)
    || jsonb_build_object('halal_checked', 'muis_2026-11-19')),
  updated_at = now()
from dish_state s where s.id = x.id and s.stall <> 'unclear';

\echo == dishes by halal label after the change
select dietary_status->'flags'->>'halal' as halal, count(*) from public.dishes where archived_at is null group by 1 order by 2 desc;

\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
commit;
\echo == applied. Publish the catalog to show it in the app.
\else
rollback;
\echo == trial only: nothing was changed.
\endif
