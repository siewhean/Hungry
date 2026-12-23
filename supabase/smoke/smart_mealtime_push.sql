-- Smoke for 20261216230000_smart_mealtime_push.sql. Runs in a transaction and rolls back.
begin;

insert into auth.users(id, email)
values ('00000000-0000-0023-0000-000000000001', 'smart-mealtime-smoke@example.invalid');

do $$
declare
  v_user uuid := '00000000-0000-0023-0000-000000000001';
  v_first timestamptz;
begin
  -- 45 minute lead, inside the last ten minutes, wrapping past midnight.
  if not app_private.mealtime_push_due('12:00', timestamp '2026-12-16 11:15') then
    raise exception 'lunch at 12:00 is due at 11:15';
  end if;
  if app_private.mealtime_push_due('12:00', timestamp '2026-12-16 12:00') then
    raise exception 'lunch at 12:00 is not due at the meal time itself';
  end if;
  if not app_private.mealtime_push_due('00:30', timestamp '2026-12-16 23:50') then
    raise exception 'supper at 00:30 is due at 23:45, ten minutes before 23:50';
  end if;
  if app_private.mealtime_push_due('bad', timestamp '2026-12-16 11:15') then
    raise exception 'a malformed time is never due';
  end if;

  -- Every run must work (the 20261214090000 version failed on a missing column).
  perform public.enqueue_mealtime_notifications(m) from unnest(array['breakfast','lunch','dinner','supper']) m;

  -- The new push kind is allowed by the outbox constraints.
  insert into public.notification_jobs (user_id, category, change_kind, dedupe_key, title, body, deep_link)
  values (v_user, 'mealtime_paused', 'mealtime_paused', 'smart-mealtime-smoke', 't', 'b', 'https://usehungry.com/settings');

  -- Turning meal picks back on clears a pause and restarts the unopened count.
  insert into public.notification_preferences (user_id, push_enabled, mealtime_suggestions, mealtime_auto_paused_at)
  values (v_user, true, false, now())
  on conflict (user_id) do update set mealtime_suggestions = false, mealtime_auto_paused_at = now();
  update public.notification_preferences set mealtime_suggestions = true where user_id = v_user;
  if (select mealtime_auto_paused_at is not null or mealtime_count_from is null
      from public.notification_preferences where user_id = v_user) then
    raise exception 'turning meal picks on must clear the pause';
  end if;

  -- record_app_open keeps the latest visit time.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.record_app_open();
  select last_seen_at into v_first from public.user_activity_days where user_id = v_user;
  if v_first is null then
    raise exception 'record_app_open must set last_seen_at';
  end if;

  if has_function_privilege('authenticated', 'public.enqueue_mealtime_notifications(text)', 'execute')
    or has_function_privilege('authenticated', 'public.prepare_notification_dispatch(jsonb)', 'execute') then
    raise exception 'push queue functions stay service role only';
  end if;
end $$;

rollback;
