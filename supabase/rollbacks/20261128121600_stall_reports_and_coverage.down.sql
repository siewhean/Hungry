lock table app_private.verified_building_cleaning_closures, public.catalog_corrections, public.activity_events in share row exclusive mode;

create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.cleaning_closures_20261128121600 as select * from app_private.verified_building_cleaning_closures with no data;
revoke all on table rollback_archive.cleaning_closures_20261128121600 from public, anon, authenticated;
insert into rollback_archive.cleaning_closures_20261128121600 select * from app_private.verified_building_cleaning_closures;
create table if not exists rollback_archive.resolved_activity_20261128121600 as select * from public.activity_events where event_type = 'catalog_correction_resolved' with no data;
revoke all on table rollback_archive.resolved_activity_20261128121600 from public, anon, authenticated;
insert into rollback_archive.resolved_activity_20261128121600 select * from public.activity_events where event_type = 'catalog_correction_resolved';
create table if not exists rollback_archive.stall_corrections_20261128121600 as select * from public.catalog_corrections where kind in ('wrong_unit','duplicate','sold_out') with no data;
revoke all on table rollback_archive.stall_corrections_20261128121600 from public, anon, authenticated;
insert into rollback_archive.stall_corrections_20261128121600 select * from public.catalog_corrections where kind in ('wrong_unit','duplicate','sold_out');

delete from app_private.request_rate_rules where route = 'rpc/get_stall_refinements';
drop function public.get_stall_refinements(text);
drop table app_private.verified_building_cleaning_closures;

drop trigger catalog_correction_acknowledge on public.catalog_corrections;
drop function app_private.acknowledge_catalog_correction();
revoke update (status) on public.catalog_corrections from authenticated;
grant update on public.catalog_corrections to authenticated;

drop index public.activity_events_once_per_catalog_correction;
delete from public.activity_events where event_type = 'catalog_correction_resolved';
alter table public.activity_events drop constraint activity_events_event_type_check;
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower',
    'follow_request', 'board_top_ten'));
alter table public.activity_events drop constraint activity_events_target_type_check;
alter table public.activity_events add constraint activity_events_target_type_check
  check (target_type in ('post', 'comment', 'profile'));

-- Keep pending and resolved reports in the original queue when reverting the app.
update public.catalog_corrections set
  note = left(kind || case when note is not null then ': ' || note else '' end, 500),
  kind = 'other'
where kind in ('wrong_unit', 'duplicate', 'sold_out');
alter table public.catalog_corrections drop constraint catalog_corrections_kind_check;
alter table public.catalog_corrections add constraint catalog_corrections_kind_check
  check (kind in ('closed', 'wrong_price', 'wrong_hours', 'wrong_dish_info', 'other'));

create or replace function public.submit_catalog_correction(
  p_venue_id text,
  p_kind text,
  p_dish_id text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_kind text := lower(nullif(trim(coalesce(p_kind, '')), ''));
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 500);
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to report a problem.' using errcode = '42501';
  end if;

  if v_kind is null
     or v_kind not in ('closed', 'wrong_price', 'wrong_hours', 'wrong_dish_info', 'other') then
    raise exception 'Unsupported correction kind.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.venues v where v.id = p_venue_id) then
    raise exception 'Unknown stall.' using errcode = '22023';
  end if;

  if p_dish_id is not null
     and not exists (
       select 1 from public.dishes d where d.id = p_dish_id and d.venue_id = p_venue_id
     ) then
    raise exception 'That dish does not belong to this stall.' using errcode = '22023';
  end if;

  -- The same open report from the same diner is already in the queue.
  select cc.id into v_id
  from public.catalog_corrections cc
  where cc.reporter_id = v_user
    and cc.venue_id = p_venue_id
    and cc.dish_id is not distinct from p_dish_id
    and cc.kind = v_kind
    and cc.status = 'open'
    and cc.created_at > now() - interval '24 hours'
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if (
    select count(*) from public.catalog_corrections cc
    where cc.reporter_id = v_user and cc.created_at > now() - interval '24 hours'
  ) >= 10 then
    raise exception 'You have sent a lot of reports today. Try again tomorrow.'
      using errcode = '54000';
  end if;

  insert into public.catalog_corrections (venue_id, dish_id, reporter_id, kind, note)
  values (p_venue_id, p_dish_id, v_user, v_kind, v_note)
  returning id into v_id;

  return v_id;
end;
$$;
