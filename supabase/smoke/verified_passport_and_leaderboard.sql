-- The fixtures and all the awards are rolled back at the end.
begin;

insert into auth.users (id) values ('00000000-0000-0d29-b000-000000000077');
insert into public.user_profiles (id, display_name, created_at)
values ('00000000-0000-0d29-b000-000000000077', 'Verified visit smoke', now() - interval '30 days')
on conflict (id) do update set created_at = excluded.created_at;

insert into public.buildings (id, name, building_type, latitude, longitude)
values ('smoke-passport-building', 'Smoke Passport Building', 'hawker_centre', 1.3404, 103.709);
insert into public.venues (id, building_id, name, floor)
values ('smoke-passport-stall', 'smoke-passport-building', 'Smoke Passport Stall', '1');
insert into public.launch_zone_places (slug, building_id)
values ('smoke-passport-place', 'smoke-passport-building');

do $$
begin
  if has_function_privilege('anon', 'public.record_verified_passport_visit(uuid,text,double precision,double precision,double precision,timestamptz)', 'execute') then
    raise exception 'Anonymous callers must not verify a visit';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-0d29-b000-000000000077', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

-- Seed three otherwise eligible stalls with zero, one and two prior visits this week.
-- Direct fixture writes use unique synthetic days, independent of today's weekday.
insert into public.venues (id, building_id, name, floor)
values
  ('smoke-passport-stall-repeat', 'smoke-passport-building', 'Smoke Repeat Stall', '1'),
  ('smoke-passport-stall-later', 'smoke-passport-building', 'Smoke Later Stall', '1');
insert into app_private.verified_passport_visits (user_id, venue_id, place_slug, visit_day, visit_week, points)
select auth.uid(), venue, null, (now() at time zone 'Asia/Singapore')::date - delta,
  date_trunc('week', now() at time zone 'Asia/Singapore')::date, 5
from (values ('smoke-passport-stall-repeat', 1), ('smoke-passport-stall-later', 1), ('smoke-passport-stall-later', 2)) as fixtures(venue, delta);

set local role authenticated;

do $$
declare v_user constant uuid := '00000000-0000-0d29-b000-000000000077';
begin
  if public.record_verified_passport_visit(v_user,'smoke-passport-stall',1.3404,103.709,10,now() - interval '3 minutes') <> 0
    or public.record_verified_passport_visit(v_user,'smoke-passport-stall',1.3404,103.709,76,now()) <> 0
    or public.record_verified_passport_visit(v_user,'smoke-passport-stall',1.3404,103.72,10,now()) <> 0 then
    raise exception 'Stale, inaccurate or distant fixes must not score';
  end if;
  if public.record_verified_passport_visit(v_user,'smoke-passport-stall',1.3404,103.709,75,now()) <> 5
    or public.record_verified_passport_visit(v_user,'smoke-passport-stall-repeat',1.3404,103.709,5,now()) <> 2.5
    or public.record_verified_passport_visit(v_user,'smoke-passport-stall-later',1.3404,103.709,5,now()) <> 1.25 then
    raise exception 'Expected first, second and third awards of 5, 2.5 and 1.25';
  end if;
  if public.record_verified_passport_visit(v_user,'smoke-passport-stall',1.3404,103.709,75,now()) <> 0 then
    raise exception 'A repeated visit on one day must not score twice';
  end if;
  if (public.get_passport_launch_zone_visits() ->> 'smoke-passport-place')::int is distinct from 3 then
    raise exception 'Passport counts distinct verified stalls per place';
  end if;
  if public.claim_passport_moments(v_user, array['stamp:smoke-passport-place-3']) is distinct from array['stamp:smoke-passport-place-3'] then
    raise exception 'An earned moment must be won at least once';
  end if;
  if cardinality(public.claim_passport_moments(v_user, array['stamp:smoke-passport-place-3'])) <> 0 then
    raise exception 'An earned moment must be won at most once';
  end if;
  if cardinality(public.claim_passport_moments('00000000-0000-0d29-b000-000000000088', array['stamp:late-account-switch'])) <> 0 then
    raise exception 'A late account switch must not consume a moment for the signed-in account';
  end if;
  if not public.get_leaderboard_visibility() then
    raise exception 'Leaderboard visibility defaults to on';
  end if;
  if public.set_leaderboard_visibility(false) then
    raise exception 'Leaderboard visibility did not turn off';
  end if;
  if public.get_leaderboard_visibility() then
    raise exception 'Leaderboard visibility must remain off';
  end if;
end;
$$;

reset role;
do $$
begin
  if exists (
    select 1 from app_private.league_cohort_scores(date_trunc('week', now() at time zone 'Asia/Singapore')::date)
    where user_id = auth.uid()
  ) then
    raise exception 'A hidden profile must leave live league reads immediately';
  end if;
  if (select count(*) from public.leaderboard_events where user_id = auth.uid() and kind = 'task') <> 3 then
    raise exception 'Visibility changes must preserve the score history';
  end if;
end;
$$;

rollback;
