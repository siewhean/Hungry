-- smoke: supabase/smoke/speed_round11_rate_counter_no_wait.sql
-- rollback: supabase/rollbacks/20261218090000_speed_round11_rate_counter_no_wait.down.sql
--
-- Speed round 11: the request counter no longer makes one caller's requests wait for each other.
--
-- app_private.check_request_rate runs before every PostgREST request (pgrst.db_pre_request). It
-- counted each POST with an upsert on one row per caller and route, and most routes share one
-- '*' row per caller. The row lock of that upsert is held until the request's transaction ends,
-- so while one request from a user ran (a search page, the dish page's reads, Home's rails), every
-- other POST from the same user or guest address waited for it. The app sends its screen reads
-- together, so they ran one after another. Live stats showed the check at 54 ms on average and
-- 8 s at worst over 22,277 calls.
--
-- Now each request adds its own row to an unlogged log and counts the rows of its key in the
-- current minute. An insert takes no lock another request waits for, so requests run together.
-- The caps, the keys, the minute window and the 429 answer are unchanged. Requests that are running
-- at the same moment do not see each other's rows until they finish, so a burst can pass a cap by
-- at most the number of requests running at once (the API has 10 database connections).
--
-- Only the counting statement in the live function body changes: the rest of the live body is
-- kept as it is, and the change stops if that statement is not found exactly. The old body is kept
-- in app_private.speed_round11_rate_backup for the rollback. The old counter table stays (its
-- cleanup job keeps running) so the rollback is instant.

create unlogged table if not exists app_private.request_rate_events (
  key text not null,
  at timestamptz not null default clock_timestamp()
);
create index if not exists request_rate_events_key_at_idx on app_private.request_rate_events (key, at);
alter table app_private.request_rate_events enable row level security;
revoke all on table app_private.request_rate_events from public, anon, authenticated;
comment on table app_private.request_rate_events is
  'One row per counted API request (key = caller and route, as in request_rate_counters). Read by app_private.check_request_rate; rows older than a few minutes are removed every minute. Unlogged: throwaway.';

create table if not exists app_private.speed_round11_rate_backup (
  saved_at timestamptz not null default now(),
  definition text not null
);
revoke all on table app_private.speed_round11_rate_backup from public, anon, authenticated;

do $$
declare
  v_def text := pg_get_functiondef('app_private.check_request_rate()'::regprocedure);
  v_old text := $old$    insert into app_private.request_rate_counters (key, bucket, hits)
    values (v_key, date_trunc('minute', now()), 1)
    on conflict (key, bucket) do update
      set hits = app_private.request_rate_counters.hits + 1
    returning hits into v_hits;$old$;
  v_new text := $new$    -- One row per request (round 11): an insert never waits for another request's row lock,
    -- so one caller's requests run together instead of one after another.
    insert into app_private.request_rate_events (key) values (v_key);
    select count(*)::integer into v_hits
    from app_private.request_rate_events
    where key = v_key and at >= date_trunc('minute', now());$new$;
begin
  if strpos(v_def, 'request_rate_events') > 0 then
    raise notice 'check_request_rate already counts with request_rate_events: nothing to change';
    return;
  end if;
  if strpos(v_def, v_old) = 0 then
    raise exception 'check_request_rate on this database does not hold the expected counting statement; nothing was changed';
  end if;
  insert into app_private.speed_round11_rate_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end;
$$;

-- Rows older than five minutes are of no use (the window is the current minute).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'prune-request-rate-events') then
      perform cron.unschedule('prune-request-rate-events');
    end if;
    perform cron.schedule(
      'prune-request-rate-events',
      '* * * * *',
      $job$delete from app_private.request_rate_events where at < now() - interval '5 minutes'$job$
    );
  end if;
end;
$$;
