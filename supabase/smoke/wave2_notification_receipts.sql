begin;

insert into auth.users(id, email)
values ('00000000-0000-0021-0000-000000000021', 'wave2-notify-smoke@example.invalid');

do $$
declare
  u uuid := '00000000-0000-0021-0000-000000000021';
  t text := 'ExponentPushToken[wave2NotifySmoke]';
  job public.notification_jobs;
  old_time timestamptz := now() - interval '10 minutes';
  candidates jsonb;
begin
  insert into public.notification_preferences(user_id, push_enabled) values (u, false);
  insert into public.user_push_tokens(user_id, token, platform, updated_at)
  values (u, t, 'ios', old_time);
  insert into public.notification_jobs(user_id, category, change_kind, dedupe_key, title, body, deep_link)
  values (u, 'weekly_picks', 'weekly_picks', 'wave2-push-blocked', 'Title', 'Body', 'https://usehungry.com/');
  if found then raise exception 'master opt-out must block enqueue'; end if;

  update public.notification_preferences set push_enabled = true where user_id = u;
  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link, status, locked_at
  ) values (u, 'weekly_picks', 'weekly_picks', 'wave2-push-allowed',
    'Title', 'Body', 'https://usehungry.com/', 'sending', now())
  returning * into job;
  candidates := jsonb_build_array(jsonb_build_object(
    'job_id', job.id, 'locked_at', job.locked_at, 'token', t, 'token_updated_at', old_time
  ));

  update public.notification_preferences set push_enabled = false where user_id = u;
  if exists(select 1 from public.prepare_notification_dispatch(candidates)) then
    raise exception 'fresh master opt-out must block dispatch';
  end if;
  update public.notification_preferences set push_enabled = true where user_id = u;
  if (select count(*) from public.prepare_notification_dispatch(candidates)) <> 1 then
    raise exception 'opted-in user must be authorized';
  end if;
  if (select status from public.notification_jobs where id = job.id) <> 'delivery_unknown' then
    raise exception 'dispatch must be checkpointed before transport';
  end if;
  perform public.record_notification_ticket_batch(jsonb_build_array(
    jsonb_build_object('job_id', job.id, 'ticket_id', 'smoke-new-registration',
      'token', t, 'token_updated_at', old_time),
    jsonb_build_object('job_id', job.id, 'ticket_id', 'smoke-successful-ticket',
      'token', t, 'token_updated_at', old_time)
  ));
  update public.notification_jobs set status = 'accepted', locked_at = null where id = job.id;
  update public.user_push_tokens set updated_at = now() where token = t;
  perform public.settle_notification_receipts(jsonb_build_array(
    jsonb_build_object('ticket_id','smoke-new-registration','status','error','error_code','DeviceNotRegistered')
  ));
  if not exists(select 1 from public.user_push_tokens where token = t) then
    raise exception 'a newer registration must survive an older receipt';
  end if;
  if (select status from public.notification_jobs where id = job.id) <> 'accepted' then
    raise exception 'a ticket must not count as delivery';
  end if;
  perform public.settle_notification_receipts(jsonb_build_array(
    jsonb_build_object('ticket_id','smoke-successful-ticket','status','ok')
  ));
  if (select status from public.notification_jobs where id = job.id) <> 'sent' then
    raise exception 'a successful receipt must settle the job';
  end if;
  perform public.prune_notification_tokens(jsonb_build_array(jsonb_build_object(
    'token', t, 'user_id', u, 'updated_at', now()
  )));
  if exists(select 1 from public.user_push_tokens where token = t) then
    raise exception 'the same dead registration should be pruned';
  end if;
end $$;

rollback;
