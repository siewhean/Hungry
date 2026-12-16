-- smoke: supabase/smoke/smart_mealtime_push.sql
-- Smarter meal picks push, after the Duolingo research (plan doc, 2026-12-16):
--
-- 1. Timing: the push is queued 45 minutes before the diner's usual meal time, as the
--    onboarding preview promises (src/features/onboarding/mealTimes.ts PUSH_LEAD_MINUTES),
--    instead of at the meal time itself.
-- 2. Recent use: a diner who opened Hungry in the last 3 hours is skipped, instead of anyone
--    who opened it at any time that Singapore day (a breakfast visit no longer cancels the
--    dinner pick). record_app_open() now keeps user_activity_days.last_seen_at.
-- 3. Fit: the pick stays within the diner's max_dish_budget, skips dishes they dismissed or
--    rated down, and never repeats a dish or a stall pushed in the last 7 days.
-- 4. Wording: the title carries the diner's name and the meal ("Siew Hean, lunch idea: Laksa"),
--    the body adds the area ("Stall · S$5.00 · near Tampines"). No diet words on the lock screen
--    (App Store 4.5.4: no sensitive personal information in pushes).
-- 5. Back off: after 5 meal picks in a row that were not opened, at most one every other day.
--    After 10 in a row, with none opened in 14 days, meal picks pause (mealtime_suggestions off,
--    mealtime_auto_paused_at set) and one last push says so. Turning meal picks back on in
--    Settings starts a fresh count.
-- 6. Only lunch and dinner are pushed, as the app's preview says (PUSHED_MEALS). Diet uses the
--    catalog card's dietary_flags and the dish's halal status, as search does; dishes has no
--    dietary_flags or meal_slots column on live.
-- 7. Bug fix: the version in 20261214090000 read user_taste_vectors.taste_vector and
--    dish_taste_vectors.taste_vector, but both columns are named "vector" (staging and the old
--    hosted copy checked 2026-12-16), and it used <=> unqualified under an empty search_path.
--    Each run raised an error, which stopped invoke_notification_worker() before it called the
--    send-notifications worker, so no push of any kind went out.
-- Rollback: supabase/rollbacks/20261216230000_smart_mealtime_push.down.sql

-- ---------------------------------------------------------------------------
-- Last time the app was opened on a day
-- ---------------------------------------------------------------------------
alter table public.user_activity_days
  add column if not exists last_seen_at timestamptz;

create index if not exists user_activity_days_last_seen_idx
  on public.user_activity_days (user_id, last_seen_at desc);

create or replace function app_private.record_app_open()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_previous date;
begin
  if v_user is null then
    raise exception 'record_app_open requires a signed-in user' using errcode = '42501';
  end if;

  insert into public.user_activity_days (user_id, activity_date, last_seen_at)
  values (v_user, v_today, now())
  on conflict (user_id, activity_date) do update
    set last_seen_at = greatest(coalesce(public.user_activity_days.last_seen_at, excluded.last_seen_at), excluded.last_seen_at);

  select max(activity_date) into v_previous
  from public.user_activity_days
  where user_id = v_user and activity_date < v_today;

  return jsonb_build_object(
    'state', public.lifecycle_state_for(v_user, v_today),
    'previousActiveDate', v_previous,
    'daysSincePrevious', v_today - v_previous
  );
end;
$$;
revoke all on function app_private.record_app_open() from public, anon, authenticated;
grant execute on function app_private.record_app_open() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Pause state for meal picks
-- ---------------------------------------------------------------------------
alter table public.notification_preferences
  add column if not exists mealtime_auto_paused_at timestamptz,
  add column if not exists mealtime_count_from timestamptz;

-- Turning meal picks back on clears the pause and starts a fresh unopened count.
create or replace function app_private.reset_mealtime_backoff()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.mealtime_suggestions and not coalesce(old.mealtime_suggestions, false) then
    new.mealtime_auto_paused_at := null;
    new.mealtime_count_from := now();
  end if;
  return new;
end;
$$;
revoke all on function app_private.reset_mealtime_backoff() from public, anon, authenticated;

drop trigger if exists notification_preferences_reset_mealtime_backoff on public.notification_preferences;
create trigger notification_preferences_reset_mealtime_backoff
  before update of mealtime_suggestions on public.notification_preferences
  for each row execute function app_private.reset_mealtime_backoff();

-- ---------------------------------------------------------------------------
-- Outbox: allow the one-off "meal picks paused" push
-- ---------------------------------------------------------------------------
alter table public.notification_jobs
  drop constraint if exists notification_jobs_category_check;
alter table public.notification_jobs
  add constraint notification_jobs_category_check
  check (category in (
    'stall_update',
    'weekly_picks',
    'merchant_low_rating',
    'mealtime',
    'mealtime_paused',
    'social_follow_request',
    'social_like_digest',
    'social_new_dishes_digest'
  ));

alter table public.notification_jobs
  drop constraint if exists notification_jobs_change_kind_check;
alter table public.notification_jobs
  add constraint notification_jobs_change_kind_check
  check (change_kind in (
    'new_dish',
    'price_change',
    'back_in_stock',
    'weekly_picks',
    'low_rating',
    'mealtime',
    'mealtime_paused',
    'follow_request',
    'like_digest',
    'new_dishes_digest'
  ));

create index if not exists idx_notification_jobs_user_mealtime
  on public.notification_jobs (user_id, created_at desc)
  where category = 'mealtime';

-- ---------------------------------------------------------------------------
-- Is a "HH:MM" time inside the last ten minutes, after moving it earlier by a lead?
-- Wraps past midnight: supper at 00:30 with a 45 minute lead is due at 23:45.
-- ---------------------------------------------------------------------------
create or replace function app_private.mealtime_push_due(
  p_meal_time text,
  p_local timestamp,
  p_lead interval default interval '45 minutes'
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when p_meal_time is null or p_meal_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then false
    else (
      with t as (
        select
          (p_meal_time::time - p_lead) as due,
          (p_local - interval '10 minutes')::time as window_start,
          p_local::time as window_end
      )
      select case
        when t.window_start <= t.window_end then t.due > t.window_start and t.due <= t.window_end
        else t.due > t.window_start or t.due <= t.window_end
      end
      from t
    )
  end;
$$;
revoke all on function app_private.mealtime_push_due(text, timestamp, interval) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Enqueue meal picks (replaces 20261214090000_audit_p0_integrity_fixes.sql)
-- ---------------------------------------------------------------------------
create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
  v_paused integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;
  -- Lunch and dinner only, as the app says (src/features/onboarding/mealTimes.ts PUSHED_MEALS).
  if p_meal not in ('lunch', 'dinner') then
    return 0;
  end if;

  -- Opted-in diners whose push for this meal is due now, with their unopened count.
  if to_regclass('pg_temp.mealtime_due') is null then
  create temporary table pg_temp.mealtime_due (
    id uuid primary key,
    usual_areas text[],
    dietary_preferences text[],
    max_dish_budget numeric,
    first_name text,
    user_vector extensions.vector,
    unopened_streak integer,
    opened_recently boolean,
    sent_last_36h boolean
  ) on commit drop;
  end if;
  truncate pg_temp.mealtime_due;

  insert into pg_temp.mealtime_due
  select
    up.id,
    up.usual_areas,
    coalesce(up.dietary_preferences, '{}'::text[]),
    up.max_dish_budget,
    -- The name as the diner gave it when short ("Siew Hean"), else its first word.
    case
      when char_length(btrim(coalesce(up.display_name, ''))) between 1 and 16 then btrim(up.display_name)
      else nullif(split_part(btrim(coalesce(up.display_name, '')), ' ', 1), '')
    end,
    utv.vector,
    (
      select count(*)::integer
      from public.notification_jobs j
      where j.user_id = up.id
        and j.category = 'mealtime'
        and j.sent_at is not null
        and j.created_at > greatest(
          coalesce(np.mealtime_count_from, '-infinity'::timestamptz),
          now() - interval '30 days',
          coalesce((
            select max(o.created_at) from public.notification_jobs o
            where o.user_id = up.id and o.category = 'mealtime' and o.opened_at is not null
          ), '-infinity'::timestamptz)
        )
    ),
    exists (
      select 1 from public.notification_jobs o
      where o.user_id = up.id and o.category = 'mealtime'
        and o.opened_at >= now() - interval '14 days'
    ),
    exists (
      select 1 from public.notification_jobs s
      where s.user_id = up.id and s.category = 'mealtime'
        and s.sent_at >= now() - interval '36 hours'
    )
  from public.user_profiles up
  join public.notification_preferences np
    on np.user_id = up.id
    and np.push_enabled
    and np.mealtime_suggestions
  left join public.user_taste_vectors utv
    on utv.user_id = up.id
  where app_private.mealtime_push_due(up.meal_times ->> p_meal, v_local)
    and cardinality(up.usual_areas) > 0
    and exists (select 1 from public.user_push_tokens t where t.user_id = up.id)
    -- Someone who opened Hungry in the last three hours is already deciding.
    and not exists (
      select 1 from public.user_activity_days ad
      where ad.user_id = up.id
        and ad.activity_date >= (v_local::date - 1)
        and coalesce(ad.last_seen_at, ad.first_seen_at) >= now() - interval '3 hours'
    )
    and not exists (
      select 1 from public.notification_jobs j
      where j.dedupe_key = concat_ws(':', up.id, 'mealtime', v_local::date, p_meal)
    );

  -- Ten unopened in a row and none opened in 14 days: pause and say so once.
  with paused as (
    update public.notification_preferences np
    set mealtime_suggestions = false,
        mealtime_auto_paused_at = now()
    from pg_temp.mealtime_due d
    where np.user_id = d.id
      and d.unopened_streak >= 10
      and not d.opened_recently
    returning np.user_id
  )
  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link
  )
  select
    p.user_id,
    'mealtime_paused',
    'mealtime_paused',
    concat_ws(':', p.user_id, 'mealtime_paused', v_local::date),
    'We''ll pause meal picks for now',
    'They don''t seem to help at the moment. Turn them back on anytime in Settings.',
    'https://usehungry.com/settings'
  from paused p
  on conflict (dedupe_key) do nothing;
  get diagnostics v_paused = row_count;

  delete from pg_temp.mealtime_due d
  where (d.unopened_streak >= 10 and not d.opened_recently)
    -- Five unopened in a row: at most one meal pick every other day.
    or (d.unopened_streak >= 5 and d.sent_last_36h);

  with choices as (
    select
      u.id as user_id,
      u.first_name,
      dish.id,
      dish.venue_id,
      dish.name,
      dish.venue_name,
      dish.price,
      dish.area_id
    from pg_temp.mealtime_due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price, a.area_id
      from app_private.mealtime_area_centres() a
      join public.catalog_releases r on r.status = 'active'
      join public.catalog_raw_dish_cards d on d.release_id = r.id
      join public.dishes source on source.id = d.id
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
      cross join lateral (
        select extensions.st_setsrid(extensions.st_makepoint(a.longitude, a.latitude), 4326)::extensions.geography as centre
      ) g
      where a.area_id = any(u.usual_areas)
        and d.price > 0
        and source.price > 0
        and d.price = source.price
        and (u.max_dish_budget is null or d.price <= u.max_dish_budget)
        and v.is_open
        and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
        -- Diet, as catalog_raw_dishes_page reads it (20261128121000): the card's flags cover every
        -- need but halal, and halal is the dish's own status, else the card or the stall's tag.
        and coalesce(d.dietary_flags, '{}'::text[]) @> array_remove(u.dietary_preferences, 'halal')
        and (
          not ('halal' = any(u.dietary_preferences))
          or case source.dietary_status -> 'flags' ->> 'halal'
            when 'yes' then true
            when 'no' then false
            else coalesce(d.dietary_flags, '{}'::text[]) @> array['halal']::text[]
              or coalesce(v.dietary_tags, '{}'::text[]) @> array['halal']::text[]
          end
        )
        -- Not a dish they dismissed or rated down.
        and not exists (
          select 1 from public.user_dish_affinities f
          where f.user_id = u.id and f.dish_id = d.id
            and (f.dismissed_until > now() or f.evidence < 0)
        )
        -- Not the same dish or stall as a meal pick in the last week.
        and not exists (
          select 1 from public.notification_jobs recent
          where recent.user_id = u.id
            and recent.category = 'mealtime'
            and recent.created_at >= now() - interval '7 days'
            and (recent.dish_id = d.id or recent.stall_id = d.venue_id)
        )
      order by
        case
          when u.user_vector is not null and dtv.vector is not null
            then (dtv.vector operator(extensions.<=>) u.user_vector)
          else 1.0
        end asc,
        d.rating desc,
        d.listing_location operator(extensions.<->) g.centre,
        d.id
      limit 1
    ) dish
  )
  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link, dish_id, stall_id
  )
  select
    c.user_id,
    'mealtime',
    'mealtime',
    concat_ws(':', c.user_id, 'mealtime', v_local::date, p_meal),
    left(concat(
      case when c.first_name is not null then c.first_name || ', ' else '' end,
      case when c.first_name is not null then p_meal else initcap(p_meal) end,
      ' idea: ',
      c.name
    ), 120),
    concat(
      c.venue_name, ' · S$', to_char(c.price, 'FM999990.00'),
      ' · near ', initcap(replace(c.area_id, '-', ' '))
    ),
    concat('https://usehungry.com/dish/', c.id),
    c.id,
    c.venue_id
  from choices c
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count + v_paused;
end;
$$;
revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

-- ---------------------------------------------------------------------------
-- Dispatch check: the meal pick body now ends with " · near <area>", so the price check
-- matches the start of the body (replaces 20261128125100_feedback_and_mealtime_notifications.sql).
-- ---------------------------------------------------------------------------
create or replace function public.prepare_notification_dispatch(p_candidates jsonb)
returns table(job_id uuid, token text, token_updated_at timestamptz)
language sql volatile security definer set search_path = '' as $$
  with candidates as materialized (
    select * from jsonb_to_recordset(p_candidates)
      as c(job_id uuid, locked_at timestamptz, token text, token_updated_at timestamptz)
  ), authorized as materialized (
    select c.*
    from candidates c
    join public.notification_jobs j on j.id = c.job_id and j.locked_at = c.locked_at
      and j.status in ('sending', 'delivery_unknown')
    join public.notification_preferences p on p.user_id = j.user_id and p.push_enabled
    join public.user_push_tokens t on t.user_id = j.user_id
      and t.token = c.token and t.updated_at = c.token_updated_at
    where j.category <> 'mealtime' or (p.mealtime_suggestions and exists (
      select 1 from public.dishes d
      join public.venues v on v.id = d.venue_id
      join public.buildings b on b.id = v.building_id
      where d.id = j.dish_id and d.price > 0 and v.is_open and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(d.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, now() at time zone 'Asia/Singapore')
        and j.created_at >= now() - interval '20 minutes'
        and exists (
          select 1 from public.catalog_raw_dish_cards dc
          join public.catalog_releases r on r.id = dc.release_id and r.status = 'active'
          where dc.id = d.id and dc.price = d.price
            and (
              j.body = concat(dc.venue_name, ' · S$', to_char(d.price,'FM999990.00'))
              or starts_with(j.body, concat(dc.venue_name, ' · S$', to_char(d.price,'FM999990.00'), ' · '))
            )
        )
    ))
  ), checkpoint as (
    update public.notification_jobs j
    set status = 'delivery_unknown', sent_at = coalesce(j.sent_at, now()),
      skip_reason = 'transport_unconfirmed'
    where status = 'sending' and exists(
      select 1 from authorized a where a.job_id = j.id and a.locked_at = j.locked_at
    )
    returning j.id
  )
  select a.job_id, a.token, a.token_updated_at from authorized a
  where exists (select 1 from checkpoint x where x.id = a.job_id)
    or exists (select 1 from public.notification_jobs j
      where j.id = a.job_id and j.locked_at = a.locked_at and j.status = 'delivery_unknown');
$$;
revoke all on function public.prepare_notification_dispatch(jsonb) from public, anon, authenticated;
grant execute on function public.prepare_notification_dispatch(jsonb) to service_role;
