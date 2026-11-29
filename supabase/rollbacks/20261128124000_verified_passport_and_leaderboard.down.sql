lock table app_private.verified_passport_visits, app_private.passport_moments, app_private.leaderboard_opt_outs in share row exclusive mode;
create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.passport_visits_20261128124000 as select * from app_private.verified_passport_visits with no data;
revoke all on table rollback_archive.passport_visits_20261128124000 from public, anon, authenticated;
insert into rollback_archive.passport_visits_20261128124000 select * from app_private.verified_passport_visits;
create table if not exists rollback_archive.passport_moments_20261128124000 as select * from app_private.passport_moments with no data;
revoke all on table rollback_archive.passport_moments_20261128124000 from public, anon, authenticated;
insert into rollback_archive.passport_moments_20261128124000 select * from app_private.passport_moments;
create table if not exists rollback_archive.leaderboard_opt_outs_20261128124000 as select * from app_private.leaderboard_opt_outs with no data;
revoke all on table rollback_archive.leaderboard_opt_outs_20261128124000 from public, anon, authenticated;
insert into rollback_archive.leaderboard_opt_outs_20261128124000 select * from app_private.leaderboard_opt_outs;
create table if not exists rollback_archive.verified_leaderboard_awards_20261128124000 as select * from public.leaderboard_events where id in (select awarded_event_id from app_private.verified_passport_visits) with no data;
revoke all on table rollback_archive.verified_leaderboard_awards_20261128124000 from public, anon, authenticated;
insert into rollback_archive.verified_leaderboard_awards_20261128124000 select * from public.leaderboard_events where id in (select awarded_event_id from app_private.verified_passport_visits);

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
  select e.id, e.kind, e.points, e.post_id, e.achievement_id, e.tier, e.created_at,
    e.voided_at is not null as voided
  from public.leaderboard_events e
  where auth.uid() is not null
    and e.user_id = auth.uid()
    and e.kind in ('post', 'off_board_post', 'new_stall', 'first_dish_photo', 'rich_post', 'achievement')
  order by e.created_at desc, e.id
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

create or replace function app_private.league_task_points(p_source_action text, p_points integer)
returns integer
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when p_source_action in ('stall_marked_tried', 'stall_saved', 'review_created', 'mission_completed')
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
  if p_user_id is null then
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
  where not exists (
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
    and app_private.can_read_author_content(s.user_id)
  order by 1, s.user_id
  limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

delete from app_private.request_rate_rules where route in (
  'rpc/record_verified_passport_visit', 'rpc/get_passport_launch_zone_visits',
  'rpc/claim_passport_moments', 'rpc/get_leaderboard_visibility', 'rpc/set_leaderboard_visibility'
);
drop function public.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz);
drop function public.get_passport_launch_zone_visits();
drop function public.claim_passport_moments(uuid, text[]);
drop function public.get_leaderboard_visibility();
drop function public.set_leaderboard_visibility(boolean);
drop function app_private.record_verified_passport_visit(uuid, text, double precision, double precision, double precision, timestamptz);
drop function app_private.get_passport_launch_zone_visits();
drop function app_private.claim_passport_moments(uuid, text[]);
drop function app_private.get_leaderboard_visibility();
drop function app_private.set_leaderboard_visibility(boolean);
drop function app_private.leaderboard_opted_out(uuid);

delete from public.leaderboard_events where id in (
  select awarded_event_id from app_private.verified_passport_visits
);
drop table app_private.verified_passport_visits;
drop table app_private.passport_moments;
insert into public.leaderboard_exclusions (user_id, reason)
select user_id, 'personal opt-out retained by Passport rollback'
from app_private.leaderboard_opt_outs
on conflict (user_id) do nothing;

drop table app_private.leaderboard_opt_outs;
