lock table public.user_feedback in share row exclusive mode;

-- expect-row-loss: public.user_feedback
-- Preserve feedback and email work in a private archive before reversing.
create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public, anon, authenticated;
create table if not exists rollback_archive.user_feedback_20261128125100
  (like public.user_feedback including all,
   foreign key (user_id) references auth.users(id) on delete cascade);
revoke all on table rollback_archive.user_feedback_20261128125100 from public, anon, authenticated;
insert into rollback_archive.user_feedback_20261128125100
  select * from public.user_feedback on conflict (user_id, request_id) do update
  set next_attempt_at = excluded.next_attempt_at, delivered_at = excluded.delivered_at;

create or replace function public.prepare_notification_dispatch(p_candidates jsonb)
returns table(job_id uuid, token text, token_updated_at timestamptz)
language sql volatile set search_path = '' as $$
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

create or replace function public.invoke_notification_worker()
returns void language plpgsql security definer set search_path = '' as $$
declare v_url text; v_token text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='notification_worker_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name='notification_worker_token';
  if v_url is null or v_token is null then return; end if;
  if not exists(select 1 from public.notification_jobs where status in ('pending','sending'))
    and not exists(select 1 from public.notification_receipts where status='pending' and next_check_at<=now()) then return; end if;
  perform net.http_post(url:=v_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_token),body:=jsonb_build_object('limit',100));
end;
$$;
revoke all on function public.invoke_notification_worker() from public,anon,authenticated;


create or replace function public.enqueue_mealtime_notifications(p_meal text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Singapore')::date;
  v_count integer;
begin
  if p_meal not in ('lunch', 'dinner') then
    raise exception 'p_meal must be lunch or dinner' using errcode = '22023';
  end if;

  insert into public.notification_jobs (
    user_id, category, change_kind, dedupe_key, title, body, deep_link
  )
  select
    np.user_id,
    'mealtime',
    'mealtime',
    concat_ws(':', np.user_id::text, 'mealtime', v_today::text, p_meal),
    case p_meal when 'lunch' then 'Can''t decide on lunch?' else 'Dinner, sorted' end,
    'Three dishes picked for your taste are ready. Tap to see them.',
    'https://usehungry.com/decide'
  from public.notification_preferences np
  where np.mealtime_suggestions
    and exists (select 1 from public.user_push_tokens t where t.user_id = np.user_id)
    and not exists (
      select 1 from public.user_activity_days d
      where d.user_id = np.user_id and d.activity_date = v_today
    )
  on conflict (dedupe_key) do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.enqueue_mealtime_notifications(text) from public, anon, authenticated;
grant execute on function public.enqueue_mealtime_notifications(text) to service_role;

drop function app_private.mealtime_area_centres();
drop function app_private.mealtime_open_at(jsonb,timestamp);
drop function public.claim_user_feedback(integer);
drop function public.submit_user_feedback(uuid,text,text);
delete from app_private.request_rate_rules where route = 'rpc/submit_user_feedback';
drop table public.user_feedback;
