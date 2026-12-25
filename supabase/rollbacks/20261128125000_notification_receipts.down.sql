-- expect-row-loss: public.notification_receipts
-- Stop the worker before downgrade. New receipt evidence and extended-state job
-- images are retained privately outside the live/public schema before reversal.
-- Before any new worker writes, up/down exactly preserves public schema and rows.
-- After new writes, unknown/accepted jobs become failed holds, never resendable.
lock table public.notification_jobs, public.notification_receipts, public.notification_preferences
  in share row exclusive mode;

create schema if not exists rollback_archive;
revoke all on schema rollback_archive from public,anon,authenticated;
create table if not exists rollback_archive.notification_receipts_20261128125000
  (like public.notification_receipts including all,
   foreign key (user_id) references auth.users(id) on delete cascade);
revoke all on rollback_archive.notification_receipts_20261128125000 from public,anon,authenticated;
insert into rollback_archive.notification_receipts_20261128125000
  select * from public.notification_receipts on conflict (ticket_id) do update set
    status=excluded.status,error_code=excluded.error_code,next_check_at=excluded.next_check_at,checked_at=excluded.checked_at;
create table if not exists rollback_archive.notification_jobs_20261128125000
  (like public.notification_jobs including all,
   foreign key (user_id) references auth.users(id) on delete cascade);
revoke all on rollback_archive.notification_jobs_20261128125000 from public,anon,authenticated;
insert into rollback_archive.notification_jobs_20261128125000
  select * from public.notification_jobs where status in ('accepted','delivery_unknown')
  on conflict (id) do nothing;
update public.notification_jobs set status='failed',skip_reason='receipt_rollout_rollback'
  where status in ('accepted','delivery_unknown');
drop function public.settle_notification_receipts(jsonb);
drop function public.claim_notification_receipts(integer);
drop function public.record_notification_ticket_batch(jsonb);
drop function public.record_notification_tickets(uuid,jsonb);
drop table public.notification_receipts;
create or replace function public.invoke_notification_worker()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_token text;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets
  where name = 'notification_worker_url';

  select decrypted_secret into v_token
  from vault.decrypted_secrets
  where name = 'notification_worker_token';

  if v_url is null or v_token is null then
    return;
  end if;

  if not exists (select 1 from public.notification_jobs where status in ('pending', 'sending')) then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_token
    ),
    body := jsonb_build_object('limit', 100)
  );
end;
$$;

revoke all on function public.invoke_notification_worker() from public, anon, authenticated;

alter table public.notification_jobs drop constraint notification_jobs_status_check;
alter table public.notification_jobs add constraint notification_jobs_status_check
  check (status in ('pending','sending','sent','skipped','failed'));

drop function public.prepare_notification_dispatch(jsonb);
drop function public.prune_notification_tokens(jsonb);
drop trigger notification_jobs_require_master_opt_in on public.notification_jobs;
drop function app_private.notification_require_master_opt_in();
-- Preserve the installation's master consent after an application rollback.
create table if not exists rollback_archive.notification_master_preferences_20261128125000 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null
);
revoke all on table rollback_archive.notification_master_preferences_20261128125000
  from public, anon, authenticated;
insert into rollback_archive.notification_master_preferences_20261128125000(user_id, push_enabled)
select user_id, push_enabled from public.notification_preferences
on conflict (user_id) do update set push_enabled = excluded.push_enabled;

-- Remove only rows the migration synthesized and which are still identical to initial defaults.
delete from public.notification_preferences p
using app_private.notification_preferences_backfill_20261128125000 b
where p.user_id = b.user_id and to_jsonb(p) = b.inserted_row;
drop table app_private.notification_preferences_backfill_20261128125000;
alter table public.notification_preferences drop column push_enabled;
