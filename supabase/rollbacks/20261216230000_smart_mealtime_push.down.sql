-- down-loses-data: only pending "meal picks paused" pushes, the pause timestamps and the last visit time, all rebuilt as the app is used.
-- Puts the meal picks push back as 20261214090000 and 20261128125100 left it: queued at the meal
-- time, skipped after any visit that day, no budget, repeat or back off rules. Removes the
-- mealtime_paused push kind (pending ones are deleted), the pause columns and trigger, and
-- user_activity_days.last_seen_at.

delete from public.notification_jobs where category = 'mealtime_paused';

alter table public.notification_jobs
  drop constraint if exists notification_jobs_category_check;
alter table public.notification_jobs
  add constraint notification_jobs_category_check
  check (category in (
    'stall_update',
    'weekly_picks',
    'merchant_low_rating',
    'mealtime',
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
    'follow_request',
    'like_digest',
    'new_dishes_digest'
  ));

drop index if exists public.idx_notification_jobs_user_mealtime;

create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := now() at time zone 'Asia/Singapore';
  v_count integer;
begin
  if p_meal not in ('breakfast', 'lunch', 'dinner', 'supper') then
    raise exception 'invalid mealtime' using errcode = '22023';
  end if;

  with due as materialized (
    select
      up.id,
      up.usual_areas,
      coalesce(up.dietary_preferences, '{}'::text[]) as dietary_preferences,
      utv.taste_vector as user_vector
    from public.user_profiles up
    join public.notification_preferences np
      on np.user_id = up.id
      and np.push_enabled
      and np.mealtime_suggestions
    left join public.user_taste_vectors utv
      on utv.user_id = up.id
    where case
      when (up.meal_times ->> p_meal) ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        then (up.meal_times ->> p_meal)::time between
          greatest(date_trunc('day', v_local), v_local - interval '10 minutes')::time
          and v_local::time
      else false
    end
      and cardinality(up.usual_areas) > 0
      and exists(select 1 from public.user_push_tokens t where t.user_id = up.id)
      and not exists (
        select 1 from public.user_activity_days ad
        where ad.user_id = up.id and ad.activity_date = v_local::date
      )
      and not exists (
        select 1 from public.notification_jobs j
        where j.dedupe_key = concat_ws(':', up.id, 'mealtime', v_local::date, p_meal)
      )
  ),
  choices as (
    select
      u.id as user_id,
      dish.id,
      dish.venue_id,
      dish.name,
      dish.venue_name,
      dish.price
    from due u
    cross join lateral (
      select d.id, d.venue_id, d.name, d.venue_name, d.price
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
        and v.is_open
        and not b.is_closed_today
        and nullif(btrim(v.closure_notice), '') is null
        and not public.dish_is_sold_out(source.availability_flags)
        and app_private.mealtime_open_at(v.opening_schedule, v_local)
        and extensions.st_dwithin(d.listing_location, g.centre, 1500)
        and (
          cardinality(u.dietary_preferences) = 0
          or coalesce(source.dietary_flags, '{}'::text[]) @> u.dietary_preferences
        )
        and (
          p_meal <> 'breakfast'
          or source.meal_slots is null
          or cardinality(source.meal_slots) = 0
          or 'breakfast' = any(source.meal_slots)
        )
      order by
        case
          when u.user_vector is not null and dtv.taste_vector is not null
            then (dtv.taste_vector <=> u.user_vector)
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
    c.name,
    concat(c.venue_name, ' · S$', to_char(c.price, 'FM999990.00')),
    concat('https://usehungry.com/dish/', c.id),
    c.id,
    c.venue_id
  from choices c
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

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
            and j.body = concat(dc.venue_name, ' · S$', to_char(d.price,'FM999990.00'))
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

drop function if exists app_private.mealtime_push_due(text, timestamp, interval);
drop trigger if exists notification_preferences_reset_mealtime_backoff on public.notification_preferences;
drop function if exists app_private.reset_mealtime_backoff();
alter table public.notification_preferences
  drop column if exists mealtime_auto_paused_at,
  drop column if exists mealtime_count_from;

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

  insert into public.user_activity_days (user_id, activity_date)
  values (v_user, v_today)
  on conflict do nothing;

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

drop index if exists public.user_activity_days_last_seen_idx;
alter table public.user_activity_days drop column if exists last_seen_at;
