-- Hides the stalls and dishes copied in from hosted Supabase on Jan 1 to 2, 2027. Deletes nothing.
-- Why: hosted is a read only snapshot and live was copied from it on Dec 6, so what hosted has and live lacked was taken off live later
-- on purpose (doubles folded Dec 18, 44,601 double dishes). A copied row = made before Dec 7, 2026, not in what the app shows, not hidden before.
-- Stalls go on the app's own hide list as 'manual'; copied dishes at stalls that stay are archived. Run before the next publish.
-- Trial, keeps nothing: psql ... -v mode=trial -f hide_copied.sql   Apply, own yes and a backup first: -v mode=apply   Undo: hide_copied_undo.sql
\set ON_ERROR_STOP 1
\pset footer off
begin;
set local lock_timeout = '5s'; set local statement_timeout = '600s';
do $$ begin
  if not exists (select 1 from public.catalog_releases where status = 'active' and created_at < '2027-01-01 15:13+00') then
    raise exception 'STOP: the catalog was published after the copy, so this rule no longer finds the copied rows';
  end if;
end $$;
create temp table shown_v on commit drop as select c.id, c.building_id, c.name from public.catalog_raw_venue_cards c join public.catalog_releases r on r.id = c.release_id and r.status = 'active';
create temp table shown_d on commit drop as select c.id, c.venue_id, c.name from public.catalog_raw_dish_cards c join public.catalog_releases r on r.id = c.release_id and r.status = 'active';
create index on shown_v (id); create index on shown_v (building_id); create index on shown_d (id); create index on shown_d (venue_id);
analyze shown_v; analyze shown_d;
create table app_private.copied_stalls_hidden_20270102 as
select v.id, v.name, v.building_id from public.venues v
where v.created_at < '2026-12-07' and not exists (select 1 from shown_v s where s.id = v.id)
  and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
  and not exists (select 1 from public.merchant_outlets m where m.venue_id = v.id);
alter table app_private.copied_stalls_hidden_20270102 add primary key (id);
create table app_private.copied_dishes_hidden_20270102 as
select d.id, d.venue_id, d.name, d.archived_at as old_archived_at, d.menu_approved_for_display as old_approved from public.dishes d
where d.created_at < '2026-12-07' and d.archived_at is null and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
  and not exists (select 1 from shown_d s where s.id = d.id)
  and exists (select 1 from shown_v s where s.id = d.venue_id);
alter table app_private.copied_dishes_hidden_20270102 add primary key (id);
alter table app_private.copied_stalls_hidden_20270102 enable row level security; alter table app_private.copied_dishes_hidden_20270102 enable row level security;
do $$ declare n int; begin
  select count(*) into n from app_private.copied_stalls_hidden_20270102;
  if n > 3193 then raise exception 'STOP: % stalls fit, but only 3193 were copied', n; end if;
  select count(*) into n from app_private.copied_dishes_hidden_20270102;
  if n > 32189 then raise exception 'STOP: % dishes fit, but only 32189 were copied', n; end if;
end $$;
create temp table kind on commit drop as
select h.id, h.name, h.building_id, case
  when exists (select 1 from shown_v s where s.building_id = h.building_id and lower(trim(s.name)) = lower(trim(h.name))) then '1 same name, same building as a shown stall'
  when exists (select 1 from shown_v s where s.building_id = h.building_id and extensions.similarity(lower(s.name), lower(h.name)) >= 0.45) then '2 close name, same building as a shown stall'
  when exists (select 1 from shown_v s where s.building_id = h.building_id and length(split_part(h.name, ' ', 1)) >= 4 and lower(split_part(s.name, ' ', 1)) = lower(split_part(h.name, ' ', 1))) then '3 same first word, same building as a shown stall'
  else '4 no match found: please look' end as kind
from app_private.copied_stalls_hidden_20270102 h;
\echo == copied stalls to hide
select k.kind, count(*) as stalls, count(*) filter (where exists (select 1 from public.dishes d where d.venue_id = k.id and d.archived_at is null)) as with_dishes from kind k group by 1 order by 1;
\echo == up to 40 copied stalls with no match, to judge by eye
select k.name, b.name as building, (select count(*) from public.dishes d where d.venue_id = k.id and d.archived_at is null) as dishes
from kind k join public.buildings b on b.id = k.building_id where k.kind like '4%' order by 3 desc, 1 limit 40;
\echo == copied dishes to hide at stalls that stay
select case when exists (select 1 from shown_d s where s.venue_id = c.venue_id and regexp_replace(lower(s.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g'))
  then '1 same dish name already shown at the stall' else '2 no such dish shown at the stall: please look' end as kind, count(*) as dishes, count(distinct venue_id) as stalls
from app_private.copied_dishes_hidden_20270102 c group by 1 order by 1;
select c.name, v.name as stall from app_private.copied_dishes_hidden_20270102 c join public.venues v on v.id = c.venue_id
where not exists (select 1 from shown_d s where s.venue_id = c.venue_id and regexp_replace(lower(s.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g'))
order by md5(c.id) limit 30;
insert into app_private.catalog_excluded_venues (venue_id, reason) select id, 'manual' from app_private.copied_stalls_hidden_20270102;
update public.dishes d set archived_at = now(), menu_approved_for_display = false, updated_at = now() from app_private.copied_dishes_hidden_20270102 c where c.id = d.id;
\echo == after: rows made before Dec 7 that a publish would still add (must be 0 and 0)
select (select count(*) from public.venues v where v.created_at < '2026-12-07' and not exists (select 1 from shown_v s where s.id = v.id)
    and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id) and not exists (select 1 from public.merchant_outlets m where m.venue_id = v.id)) as stalls,
  (select count(*) from public.dishes d where d.created_at < '2026-12-07' and d.archived_at is null and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
    and not exists (select 1 from shown_d s where s.id = d.id) and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = d.venue_id)) as dishes;
\if :{?mode}
\else
\set mode trial
\endif
select :'mode' = 'apply' as keep \gset
\if :keep
commit;
\else
rollback;
\endif
