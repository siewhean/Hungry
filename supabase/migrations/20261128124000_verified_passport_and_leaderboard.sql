-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/verified_passport_and_leaderboard.sql

create table app_private.verified_passport_visits (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  venue_id text not null,
  place_slug text,
  visit_day date not null,
  visit_week date not null,
  points numeric(8,2) not null check (points >= 0),
  awarded_event_id uuid references public.leaderboard_events(id) on delete set null,
  verified_at timestamptz not null default now(),
  primary key (user_id, venue_id, visit_day)
);
alter table app_private.verified_passport_visits enable row level security;
revoke all on app_private.verified_passport_visits from public, anon, authenticated;
create index on app_private.verified_passport_visits (user_id, venue_id, visit_week);
create unique index on app_private.verified_passport_visits (awarded_event_id);

create table app_private.passport_moments (
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  moment_id text not null,
  unlocked_at timestamptz not null default now(),
  celebrated_at timestamptz not null default now(),
  primary key (user_id, moment_id)
);
alter table app_private.passport_moments enable row level security;
revoke all on app_private.passport_moments from public, anon, authenticated;

create table app_private.leaderboard_opt_outs (
  user_id uuid primary key references public.user_profiles(id) on delete cascade
);
alter table app_private.leaderboard_opt_outs enable row level security;
revoke all on app_private.leaderboard_opt_outs from public, anon, authenticated;

-- Restore personal opt-outs retained by the down migration without modifying
-- administrative exclusions.
insert into app_private.leaderboard_opt_outs (user_id)
select user_id from public.leaderboard_exclusions
where reason = 'personal opt-out retained by Passport rollback'
on conflict do nothing;
delete from public.leaderboard_exclusions
where reason = 'personal opt-out retained by Passport rollback';

create function app_private.leaderboard_opted_out(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app_private.leaderboard_opt_outs where user_id = p_user_id);
$$;
revoke all on function app_private.leaderboard_opted_out(uuid) from public, anon, authenticated;

create function app_private.record_verified_passport_visit(
  p_user_id uuid, p_venue_id text, p_lat double precision, p_lng double precision,
  p_accuracy double precision, p_fixed_at timestamptz
)
returns numeric
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lat double precision;
  v_lng double precision;
  v_place_slug text;
  v_day date := (now() at time zone 'Asia/Singapore')::date;
  v_week date := date_trunc('week', v_day::timestamp)::date;
  v_repeats integer;
  v_points numeric(8,2);
  v_event_id uuid;
begin
  if auth.uid() is null or p_user_id is distinct from auth.uid() then
    raise exception 'Sign in to verify a visit.' using errcode = '42501';
  end if;
  if p_fixed_at is null or p_fixed_at < now() - interval '2 minutes'
    or p_fixed_at > now() + interval '5 seconds'
    or p_accuracy is null or p_accuracy not between 0 and 75
    or p_lat is null or p_lat not between -90 and 90
    or p_lng is null or p_lng not between -180 and 180 then
    return 0;
  end if;

  select coalesce(v.latitude, b.latitude), coalesce(v.longitude, b.longitude), place.slug
  into v_lat, v_lng, v_place_slug
  from public.venues v
  join public.buildings b on b.id = v.building_id
  left join public.launch_zone_places place on place.building_id = b.id
  where v.id = p_venue_id
    and not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    );

  if v_lat is null or v_lng is null or
    12742000 * asin(sqrt(least(1.0,
      sin(radians(v_lat - p_lat) / 2)^2
      + cos(radians(p_lat)) * cos(radians(v_lat)) * sin(radians(v_lng - p_lng) / 2)^2
    ))) > 150 then
    return 0;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('passport:visit:' || p_user_id || ':' || p_venue_id, 0));
  select count(*) into v_repeats
  from app_private.verified_passport_visits
  where user_id = p_user_id and venue_id = p_venue_id and visit_week = v_week;

  -- The existing stall_marked_tried award was five points.
  v_points := case v_repeats when 0 then 5 when 1 then 2.5 when 2 then 1.25 else 0 end;
  insert into app_private.verified_passport_visits (user_id, venue_id, place_slug, visit_day, visit_week, points)
  values (p_user_id, p_venue_id, v_place_slug, v_day, v_week, v_points)
  on conflict (user_id, venue_id, visit_day) do nothing;
  if not found then return 0; end if;

  if v_points > 0 then
    insert into public.leaderboard_events (user_id, kind, points, venue_id)
    values (p_user_id, 'task', v_points, p_venue_id)
    returning id into v_event_id;
    update app_private.verified_passport_visits
    set awarded_event_id = v_event_id
    where user_id = p_user_id and venue_id = p_venue_id and visit_day = v_day;
  end if;
  return v_points;
end;
$$;

create function app_private.get_passport_launch_zone_visits()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(counts.place_slug, counts.stalls), '{}'::jsonb)
  from (
    select place_slug, count(distinct venue_id) as stalls
    from app_private.verified_passport_visits
    where user_id = auth.uid() and place_slug is not null
    group by place_slug
  ) counts;
$$;

create function app_private.claim_passport_moments(p_user_id uuid, p_moment_ids text[])
returns text[]
language sql
volatile
security definer
set search_path = ''
as $$
  with won as (
    insert into app_private.passport_moments (user_id, moment_id)
    select auth.uid(), moment_id from unnest(p_moment_ids[1:40]) moment_id
    where auth.uid() is not null and auth.uid() = p_user_id
      and moment_id ~ '^(stamp:[a-z0-9-]{1,64}|achievement:[a-z0-9-]{1,48}:[1-4]|goal:[0-9]{4}-W[0-9]{2})$'
    order by moment_id
    on conflict (user_id, moment_id) do nothing
    returning moment_id
  )
  select coalesce(array_agg(moment_id), '{}'::text[]) from won;
$$;

create function app_private.set_leaderboard_visibility(p_visible boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null or p_visible is null then
    raise exception 'Sign in to update leaderboard visibility.' using errcode = '42501';
  end if;
  if p_visible then
    delete from app_private.leaderboard_opt_outs where user_id = v_user;
  else
    insert into app_private.leaderboard_opt_outs (user_id) values (v_user)
    on conflict (user_id) do nothing;
    delete from public.leaderboard_standings where user_id = v_user;
  end if;
  return p_visible;
end;
$$;

create function app_private.get_leaderboard_visibility()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not app_private.leaderboard_opted_out(auth.uid());
$$;

create function public.record_verified_passport_visit(
  p_user_id uuid, p_venue_id text, p_lat double precision, p_lng double precision,
  p_accuracy double precision, p_fixed_at timestamptz
)
returns numeric language sql volatile security invoker set search_path = '' as $$
  select app_private.record_verified_passport_visit(p_user_id, p_venue_id, p_lat, p_lng, p_accuracy, p_fixed_at);
$$;
create function public.get_passport_launch_zone_visits()
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select app_private.get_passport_launch_zone_visits();
$$;
create function public.claim_passport_moments(p_user_id uuid, p_moment_ids text[])
returns text[] language sql volatile security invoker set search_path = '' as $$
  select app_private.claim_passport_moments(p_user_id, p_moment_ids);
$$;
create function public.set_leaderboard_visibility(p_visible boolean)
returns boolean language sql volatile security invoker set search_path = '' as $$
  select app_private.set_leaderboard_visibility(p_visible);
$$;
create function public.get_leaderboard_visibility()
returns boolean language sql volatile security invoker set search_path = '' as $$
  select app_private.get_leaderboard_visibility();
$$;

revoke all on function
  app_private.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  app_private.get_passport_launch_zone_visits(), app_private.claim_passport_moments(uuid, text[]),
  app_private.set_leaderboard_visibility(boolean), app_private.get_leaderboard_visibility(),
  public.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  public.get_passport_launch_zone_visits(), public.claim_passport_moments(uuid, text[]),
  public.set_leaderboard_visibility(boolean), public.get_leaderboard_visibility()
from public, anon, authenticated;
grant execute on function
  app_private.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  app_private.get_passport_launch_zone_visits(), app_private.claim_passport_moments(uuid, text[]),
  app_private.set_leaderboard_visibility(boolean), app_private.get_leaderboard_visibility(),
  public.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz),
  public.get_passport_launch_zone_visits(), public.claim_passport_moments(uuid, text[]),
  public.set_leaderboard_visibility(boolean), public.get_leaderboard_visibility()
to authenticated;

insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note) values
  ('rpc/record_verified_passport_visit', 1, 12, 'verify a nearby stall visit'),
  ('rpc/get_passport_launch_zone_visits', 1, 30, 'own Passport launch-zone counts'),
  ('rpc/claim_passport_moments', 1, 30, 'claim own Passport celebrations'),
  ('rpc/get_leaderboard_visibility', 1, 30, 'own leaderboard visibility'),
  ('rpc/set_leaderboard_visibility', 1, 10, 'set own leaderboard visibility')
on conflict (route) do nothing;

create or replace function app_private.league_task_points(p_source_action text, p_points integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_source_action in ('stall_saved', 'review_created', 'mission_completed')
      then greatest(coalesce(p_points, 0), 0)
    else 0
  end;
$$;

create or replace function app_private.join_league_week(p_user_id uuid, p_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_week date := date_trunc('week', coalesce(p_at, now()) at time zone 'Asia/Singapore')::date;
  v_tier smallint;
  v_cohort uuid;
  v_joined uuid;
begin
  if p_user_id is null or app_private.leaderboard_opted_out(p_user_id) then
    return null;
  end if;
  -- Every point of the week holds this week's lock shared until it commits; the close takes it
  -- exclusive, so a close waits for points still in flight instead of missing them.
  perform pg_advisory_xact_lock_shared(hashtextextended('league:week:' || v_week::text, 0));
  select m.cohort_id into v_cohort
  from league_memberships m
  where m.week_start = v_week and m.user_id = p_user_id;
  if v_cohort is not null then
    return v_cohort;
  end if;
  if exists (
    select 1 from leaderboard_exclusions x
    where x.user_id = p_user_id and (x.until is null or x.until > now())
  ) then
    return null;
  end if;

  -- This week's tier is what last week's close decided. If the account played last week and
  -- that week is not closed yet (the first points after Monday 00:00, or a late close job),
  -- close it now; the close is once only, so the scheduled close later changes nothing.
  if exists (
    select 1 from league_memberships m
    where m.week_start = v_week - 7 and m.user_id = p_user_id
  ) and not exists (
    select 1 from league_week_results r
    where r.week_start = v_week - 7 and r.user_id = p_user_id
  ) then
    perform app_private.close_league_week(v_week - 7);
  end if;

  v_tier := coalesce(
    (select t.tier from league_user_tiers t where t.user_id = p_user_id),
    app_private.league_setting('start_tier')
  );
  perform pg_advisory_xact_lock(hashtextextended('league:join:' || v_week::text || ':' || v_tier::text, 0));

  select m.cohort_id into v_cohort
  from league_memberships m
  where m.week_start = v_week and m.user_id = p_user_id;
  if v_cohort is not null then
    return v_cohort;
  end if;

  select c.id into v_cohort
  from league_cohorts c
  where c.week_start = v_week
    and c.tier = v_tier
    and c.member_count < app_private.league_setting('cohort_size')
  order by c.created_at, c.id
  limit 1
  for update;

  if v_cohort is null then
    insert into league_cohorts (week_start, tier)
    values (v_week, v_tier)
    returning id into v_cohort;
  end if;

  insert into league_memberships (week_start, user_id, cohort_id, tier)
  values (v_week, p_user_id, v_cohort, v_tier)
  on conflict (week_start, user_id) do nothing
  returning cohort_id into v_joined;

  if v_joined is null then
    return (select m.cohort_id from league_memberships m
      where m.week_start = v_week and m.user_id = p_user_id);
  end if;
  update league_cohorts set member_count = member_count + 1 where id = v_cohort;
  return v_cohort;
end;
$$;

create or replace function app_private.leaderboard_scores(
  p_board text,
  p_from timestamptz,
  p_to timestamptz
)
returns table (user_id uuid, score numeric)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select e.user_id,
    round(sum(
      case when p_board = 'trending'
        then e.points * power(0.5, extract(epoch from (p_to - e.created_at)) / 259200.0)
        else e.points
      end
    )::numeric, 2) as score
  from public.leaderboard_events e
  join public.user_profiles up on up.id = e.user_id
  where e.voided_at is null
    and e.created_at >= p_from
    and e.created_at < p_to
    and (
      (p_board = 'active' and e.kind in ('post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task'))
      or (p_board = 'trending' and e.kind in ('follower', 'like', 'save', 'share'))
    )
    and not app_private.leaderboard_opted_out(e.user_id)
    and up.created_at <= p_to - interval '7 days'
    and not exists (
      select 1 from public.leaderboard_exclusions x
      where x.user_id = e.user_id and (x.until is null or x.until > p_to)
    )
    and (
      e.post_id is null
      or (
        not exists (
          select 1 from public.post_moderation_states pms
          where pms.post_id = e.post_id and pms.state in ('under_review', 'hidden', 'removed')
        )
        and (
          select count(*) from public.post_reports r
          where r.post_id = e.post_id and r.status in ('open', 'reviewing')
        ) < 2
      )
    )
  group by e.user_id
  having sum(e.points) > 0;
$$;

create or replace function app_private.league_cohort_scores(p_week_start date, p_cohort_id uuid default null)
returns table (user_id uuid, cohort_id uuid, tier smallint, score numeric, joined_at timestamptz)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with bounds as (
    select p_week_start::timestamp at time zone 'Asia/Singapore' as from_at,
      (p_week_start + 7)::timestamp at time zone 'Asia/Singapore' as to_at
  ),
  members as (
    select m.user_id, m.cohort_id, m.tier, m.joined_at
    from public.league_memberships m
    where m.week_start = p_week_start
      and (p_cohort_id is null or m.cohort_id = p_cohort_id)
  ),
  points as (
    select e.user_id, sum(e.points) as score
    from public.leaderboard_events e
    join members mm on mm.user_id = e.user_id
    cross join bounds b
    where e.voided_at is null
      and e.created_at >= b.from_at
      and e.created_at < b.to_at
      and e.kind in ('post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement', 'task')
      and (
        e.post_id is null
        or (
          not exists (
            select 1 from public.post_moderation_states pms
            where pms.post_id = e.post_id and pms.state in ('under_review', 'hidden', 'removed')
          )
          and (
            select count(*) from public.post_reports r
            where r.post_id = e.post_id and r.status in ('open', 'reviewing')
          ) < 2
        )
      )
    group by e.user_id
  )
  select m.user_id, m.cohort_id, m.tier,
    round(greatest(coalesce(p.score, 0), 0)::numeric, 2) as score,
    m.joined_at
  from members m
  left join points p on p.user_id = m.user_id
  where not app_private.leaderboard_opted_out(m.user_id)
    and not exists (
    select 1 from public.leaderboard_exclusions x
    where x.user_id = m.user_id
      and (x.until is null or x.until > (select b.to_at from bounds b))
  );
$$;

create or replace function app_private.get_my_league_status()
returns table (
  tier smallint,
  is_member boolean,
  cohort_id uuid,
  cohort_size integer,
  rank integer,
  week_points numeric,
  promotion_line_points numeric,
  points_to_promotion numeric,
  promote_count integer,
  relegate_count integer,
  week_start date,
  week_ends_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with wk as (
    select date_trunc('week', now() at time zone 'Asia/Singapore')::date as week_start
  ),
  me as (
    select m.cohort_id, m.tier
    from public.league_memberships m, wk
    where m.week_start = wk.week_start and m.user_id = auth.uid()
      and not app_private.leaderboard_opted_out(m.user_id)
  ),
  board as (
    select s.user_id, s.score, s.joined_at,
      row_number() over (order by s.score desc, s.joined_at, s.user_id)::integer as rank
    from wk, me, app_private.league_cohort_scores(wk.week_start, me.cohort_id) s
  ),
  mine as (
    select b.rank, b.score, b.joined_at from board b where b.user_id = auth.uid()
  ),
  -- The member on the promotion line, and whether a tie with them would rank the caller ahead
  -- (the ranking breaks ties by who joined first, then by id).
  line as (
    select
      coalesce(
        (select b.score from board b where b.rank = app_private.league_setting('promote_count')),
        0
      ) as points,
      coalesce((
        select (m.joined_at, auth.uid()) < (b.joined_at, b.user_id)
        from board b, mine m
        where b.rank = app_private.league_setting('promote_count')
      ), false) as tie_wins
  ),
  tier as (
    select coalesce(
      (select me.tier from me),
      (select t.tier from public.league_user_tiers t where t.user_id = auth.uid()),
      app_private.league_setting('start_tier')
    )::smallint as tier
  )
  select
    tier.tier,
    exists (select 1 from me) as is_member,
    (select me.cohort_id from me),
    (select count(*)::integer from board),
    (select mine.rank from mine),
    coalesce((select mine.score from mine), 0),
    case when tier.tier < app_private.league_setting('tier_count') then line.points end,
    case
      when tier.tier >= app_private.league_setting('tier_count') then null
      when not exists (select 1 from mine) then null
      when (select mine.rank from mine) <= app_private.league_setting('promote_count')
        and (select mine.score from mine) > 0 then 0
      else greatest(
        line.points - (select mine.score from mine) + case when line.tie_wins then 0 else 1 end,
        1
      )
    end,
    app_private.league_setting('promote_count'),
    app_private.league_setting('relegate_count'),
    wk.week_start,
    (wk.week_start + 7)::timestamp at time zone 'Asia/Singapore'
  from wk, line, tier
  where auth.uid() is not null;
$$;

create or replace function app_private.get_leaderboard(
  p_board text,
  p_period text default 'week',
  p_scope text default 'everyone',
  p_limit integer default 50
)
returns table (
  rank integer,
  user_id uuid,
  display_name text,
  avatar_url text,
  score numeric,
  is_me boolean,
  computed_at timestamptz
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select
    (case when p_scope = 'following'
      then rank() over (order by s.score desc)
      else s.rank
    end)::integer as rank,
    s.user_id,
    up.display_name,
    up.avatar_url,
    s.score,
    s.user_id = auth.uid() as is_me,
    s.computed_at
  from public.leaderboard_standings s
  join public.user_profiles up on up.id = s.user_id
  where auth.uid() is not null
    and s.board = p_board
    and s.period = case when p_board = 'trending' then 'week' else p_period end
    and (
      coalesce(p_scope, 'everyone') <> 'following'
      or s.user_id = auth.uid()
      or exists (
        select 1 from public.follows f
        where f.follower_id = auth.uid() and f.followee_id = s.user_id and f.status = 'approved'
      )
    )
    and not app_private.leaderboard_opted_out(s.user_id)
    and app_private.can_read_author_content(s.user_id)
  order by 1, s.user_id
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

create or replace function app_private.get_my_portfolio_points(p_limit integer default 30)
returns table (
  id uuid,
  kind text,
  points numeric,
  post_id uuid,
  achievement_id text,
  tier smallint,
  created_at timestamptz,
  voided boolean
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  select e.id, case when v.awarded_event_id is not null then 'verified_visit' else e.kind end, e.points, e.post_id, e.achievement_id, e.tier, e.created_at,
    e.voided_at is not null as voided
  from public.leaderboard_events e
  left join app_private.verified_passport_visits v on v.awarded_event_id = e.id
  where auth.uid() is not null
    and e.user_id = auth.uid()
    and (v.awarded_event_id is not null
      or e.kind in ('post', 'off_board_post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement'))
  order by e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;
