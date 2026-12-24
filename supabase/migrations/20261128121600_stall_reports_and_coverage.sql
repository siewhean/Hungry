-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/stall_reports_and_coverage.sql
set local lock_timeout = '2s';

alter table public.catalog_corrections drop constraint catalog_corrections_kind_check;
alter table public.catalog_corrections add constraint catalog_corrections_kind_check
  check (kind in ('closed', 'wrong_price', 'wrong_hours', 'wrong_unit', 'wrong_dish_info',
    'duplicate', 'sold_out', 'other'));

alter table public.activity_events drop constraint activity_events_event_type_check;
alter table public.activity_events add constraint activity_events_event_type_check
  check (event_type in ('new_like', 'new_comment', 'new_reply', 'new_follower',
    'follow_request', 'board_top_ten', 'catalog_correction_resolved'));
alter table public.activity_events drop constraint activity_events_target_type_check;
alter table public.activity_events add constraint activity_events_target_type_check
  check (target_type in ('post', 'comment', 'profile', 'catalog_correction'));

create unique index activity_events_once_per_catalog_correction
  on public.activity_events (recipient_id, target_id)
  where event_type = 'catalog_correction_resolved';

create function app_private.acknowledge_catalog_correction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  new.resolved_at := coalesce(new.resolved_at, now());
  new.resolved_by := coalesce(new.resolved_by, auth.uid());

  -- Use the reporter as the actor of this system event, so no ops identity is disclosed.
  insert into public.activity_events (recipient_id, actor_id, event_type, target_type, target_id)
  values (new.reporter_id, new.reporter_id, 'catalog_correction_resolved', 'catalog_correction', new.id)
  on conflict (recipient_id, target_id) where event_type = 'catalog_correction_resolved' do nothing;
  return new;
end;
$$;

revoke all on function app_private.acknowledge_catalog_correction() from public, anon, authenticated;
create trigger catalog_correction_acknowledge
before update of status on public.catalog_corrections
for each row when (old.status = 'open' and new.status in ('fixed', 'dismissed'))
execute function app_private.acknowledge_catalog_correction();

-- The original ops-admin update policy continues to authorize status transitions.
-- Only the trigger writes audited resolution metadata.
revoke update on public.catalog_corrections from authenticated;
grant update (status) on public.catalog_corrections to authenticated;

create table app_private.verified_building_cleaning_closures (
  building_id text not null references public.buildings(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  source_url text not null check (source_url like 'https://%'),
  verified_at timestamptz not null,
  primary key (building_id, starts_at)
);
alter table app_private.verified_building_cleaning_closures enable row level security;
revoke all on app_private.verified_building_cleaning_closures from public, anon, authenticated;
grant select, insert, update, delete on app_private.verified_building_cleaning_closures to service_role;

create function public.get_stall_refinements(p_venue_id text)
returns table (
  neighbors jsonb,
  start_here jsonb,
  sold_out_until timestamptz,
  cleaning_until timestamptz
)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  with target as materialized (
    select v.id, v.building_id, v.floor
    from public.venues v
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  candidates as materialized (
    select v.id, v.name, v.unit_number, v.floor
    from target t
    join public.venues v on v.building_id = t.building_id and v.id <> t.id
    where not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    )
  ),
  covered as (
    select c.*, count(d.id) as dish_count
    from candidates c
    join public.dishes d on d.venue_id = c.id
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
    group by c.id, c.name, c.unit_number, c.floor
    order by dish_count desc, c.name, c.id
    limit 4
  ),
  nearby as (
    select c.*, case when c.floor = t.floor then 0 else 1 end as floor_rank
    from candidates c
    cross join target t
    order by floor_rank, c.unit_number, c.name, c.id
    limit 6
  ),
  singapore_day as (
    select date_trunc('day', now() at time zone 'Asia/Singapore') as start_local
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'unit_number', n.unit_number)
                       order by n.floor_rank, n.unit_number, n.name, n.id)
      from nearby n
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'unit_number', c.unit_number)
                       order by c.dish_count desc, c.name, c.id)
      from covered c
    ), '[]'::jsonb),
    (
      select (sg.start_local + interval '1 day') at time zone 'Asia/Singapore'
      where (
        select count(distinct correction.reporter_id)
        from public.catalog_corrections correction
        where correction.venue_id = t.id
          and correction.kind = 'sold_out'
          and correction.dish_id is null
          and correction.status <> 'dismissed'
          and correction.created_at >= sg.start_local at time zone 'Asia/Singapore'
          and correction.created_at <= now()
      ) >= 2
    ),
    (
      select max(closure.ends_at)
      from app_private.verified_building_cleaning_closures closure
      where closure.building_id = t.building_id
        and closure.verified_at <= now()
        and closure.starts_at <= now()
        and closure.ends_at > now()
    )
  from target t cross join singapore_day sg;
$$;

revoke all on function public.get_stall_refinements(text) from public, anon, authenticated;
grant execute on function public.get_stall_refinements(text) to anon, authenticated, service_role;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/get_stall_refinements', 90, 120, 'Same-place stall cards, sold-out checks and verified cleaning closures');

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
     or v_kind not in ('closed', 'wrong_price', 'wrong_hours', 'wrong_unit', 'wrong_dish_info',
       'duplicate', 'sold_out', 'other') then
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

  if p_dish_id is not null and v_kind in ('wrong_unit', 'duplicate', 'sold_out') then
    raise exception 'Report this from the stall page.' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('catalog_correction:' || v_user::text, 0));

  -- The same open report from the same diner is already in the queue.
  select cc.id into v_id
  from public.catalog_corrections cc
  where cc.reporter_id = v_user
    and cc.venue_id = p_venue_id
    and cc.dish_id is not distinct from p_dish_id
    and cc.kind = v_kind
    and cc.status = 'open'
    and cc.created_at > case
      when v_kind = 'sold_out' then
        date_trunc('day', now() at time zone 'Asia/Singapore') at time zone 'Asia/Singapore'
      else now() - interval '24 hours'
    end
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
