-- Undo speed round 11: put back the counting upsert in app_private.check_request_rate from the
-- body saved before the change, and stop the event log cleanup job. The event log table is left
-- (empty) so a later run of round 11 needs no new table.
do $$
declare v_def text;
begin
  select definition into v_def from app_private.speed_round11_rate_backup order by saved_at desc limit 1;
  if v_def is null then
    raise exception 'no saved check_request_rate body in app_private.speed_round11_rate_backup; nothing was changed';
  end if;
  execute v_def;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'prune-request-rate-events'$q$;
  end if;
end;
$$;
truncate app_private.request_rate_events;
delete from supabase_migrations.schema_migrations where version = '20261218090000';
