-- Folds each stall record that is the same outlet saved twice into the record kept by the plan
-- (app_private.stall_merge_plan_20261218, only groups with one unit or no unit given).
-- The kept record takes the other's logo, photo and website when it has none. The folded record's
-- dishes move to the kept record but stay hidden, because the kept record already has the fuller menu.
-- A user's stall signals move to the kept record. Stops without changing anything if saves, visits,
-- reviews or any other table point at a folded record. Undo: undo.sql. Does not republish.
\set ON_ERROR_STOP 1
\pset footer off
begin;
create table app_private.stall_merge_map_20261218 as
select fold_id, keep_id from app_private.stall_merge_plan_20261218 where units <= 1 and fold_id <> keep_id;
-- leave out any record that a user's correction, save, visit or review points at, so nothing of theirs moves
create temp table skipped (fold_id text, tbl text);
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.venues'::regclass
      and c.conrelid not in ('public.dishes'::regclass, 'public.user_stall_affinities'::regclass)
  loop
    execute format('insert into skipped select distinct %I, %L from %s where %I in (select fold_id from app_private.stall_merge_map_20261218)', r.col, r.tbl::text, r.tbl, r.col);
  end loop;
end $$;
delete from app_private.stall_merge_map_20261218 where fold_id in (select fold_id from skipped);
\echo '== left out because something of a user points at them'
select tbl, count(*) records from skipped group by 1;
create table app_private.stall_merge_venues_backup_20261218 as
select v.* from venues v where v.id in (select fold_id from app_private.stall_merge_map_20261218)
   or v.id in (select keep_id from app_private.stall_merge_map_20261218);
create table app_private.stall_merge_dishes_backup_20261218 as
select d.id as dish_id, d.venue_id as old_venue_id, d.archived_at as old_archived_at, d.menu_approved_for_display as old_approved
from dishes d join app_private.stall_merge_map_20261218 m on d.venue_id = m.fold_id;
create table app_private.stall_merge_affinity_backup_20261218 as
select a.* from user_stall_affinities a
where a.venue_id in (select fold_id from app_private.stall_merge_map_20261218)
   or (a.venue_id in (select keep_id from app_private.stall_merge_map_20261218)
       and a.user_id in (select user_id from user_stall_affinities where venue_id in (select fold_id from app_private.stall_merge_map_20261218)));
insert into user_stall_affinities as u
  (user_id, venue_id, evidence, abs_evidence, evidence_count, first_event_at, last_event_at, dismissed_until, updated_at)
select a.user_id, m.keep_id, sum(a.evidence), sum(a.abs_evidence), sum(a.evidence_count), min(a.first_event_at), max(a.last_event_at), max(a.dismissed_until), now()
from user_stall_affinities a join app_private.stall_merge_map_20261218 m on a.venue_id = m.fold_id
group by a.user_id, m.keep_id
on conflict (user_id, venue_id) do update set
  evidence = u.evidence + excluded.evidence, abs_evidence = u.abs_evidence + excluded.abs_evidence,
  evidence_count = u.evidence_count + excluded.evidence_count,
  first_event_at = least(u.first_event_at, excluded.first_event_at), last_event_at = greatest(u.last_event_at, excluded.last_event_at),
  dismissed_until = greatest(u.dismissed_until, excluded.dismissed_until), updated_at = now();
delete from user_stall_affinities where venue_id in (select fold_id from app_private.stall_merge_map_20261218);
do $$
declare r record; n bigint;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.venues'::regclass
      and c.conrelid not in ('public.dishes'::regclass, 'public.user_stall_affinities'::regclass)
  loop
    execute format('select count(*) from %s where %I in (select fold_id from app_private.stall_merge_map_20261218)', r.tbl, r.col) into n;
    if n > 0 then raise exception 'Stopped, nothing changed: % has % rows pointing at a record that would be folded', r.tbl, n; end if;
  end loop;
end $$;
update venues k set logo_url = coalesce(k.logo_url, f.logo_url), website_url = coalesce(nullif(k.website_url, ''), f.website_url),
       unit_number = coalesce(nullif(k.unit_number, ''), f.unit_number), updated_at = now()
from app_private.stall_merge_map_20261218 m join venues f on f.id = m.fold_id
where k.id = m.keep_id;
update dishes d set venue_id = m.keep_id, archived_at = coalesce(d.archived_at, now()), menu_approved_for_display = false, updated_at = now()
from app_private.stall_merge_map_20261218 m where d.venue_id = m.fold_id;
delete from venues where id in (select fold_id from app_private.stall_merge_map_20261218);
\echo '== result'
select count(*) as records_folded, count(distinct keep_id) as outlets_kept,
       (select count(*) from app_private.stall_merge_dishes_backup_20261218) as dishes_moved_and_hidden
from app_private.stall_merge_map_20261218;
commit;
