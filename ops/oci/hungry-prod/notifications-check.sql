-- Read-only check of the push pipeline on the VM. Changes nothing.
--   docker exec -i hungry-prod-db psql -U postgres -X < ops/oci/hungry-prod/notifications-check.sql
\echo '== 1. Worker URL and token in Vault (both must be true)'
select
  exists (select 1 from vault.decrypted_secrets where name = 'notification_worker_url' and nullif(decrypted_secret, '') is not null) as worker_url_set,
  exists (select 1 from vault.decrypted_secrets where name = 'notification_worker_token' and nullif(decrypted_secret, '') is not null) as worker_token_set;

\echo '== 2. Scheduled jobs that call the worker (active must be true)'
select jobid, jobname, schedule, active, left(command, 80) as command
from cron.job
where command ilike '%notification%';

\echo '== 3. Last 10 runs of those jobs (status failed = the run raised an error)'
select d.jobid, d.status, d.start_time, left(d.return_message, 160) as message
from cron.job_run_details d
join cron.job j on j.jobid = d.jobid
where j.command ilike '%notification%'
order by d.start_time desc
limit 10;

\echo '== 4. Phones registered for push, by platform'
select platform, count(*) from public.user_push_tokens group by platform;

\echo '== 5. Who has meal picks or weekly picks on'
select count(*) filter (where push_enabled) as push_on,
       count(*) filter (where push_enabled and mealtime_suggestions) as meal_picks_on,
       count(*) filter (where push_enabled and weekly_picks) as weekly_picks_on
from public.notification_preferences;

\echo '== 6. Push queue in the last 7 days, by kind and outcome'
select category, status, coalesce(skip_reason, '') as skip_reason, count(*)
from public.notification_jobs
where created_at >= now() - interval '7 days'
group by 1, 2, 3
order by 1, 2, 3;

\echo '== 7. Does the meal picks function run? (an error here stops every push)'
begin;
select public.enqueue_mealtime_notifications('lunch') as queued_now;
rollback;
