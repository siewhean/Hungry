-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/discovery_feed_candidate_scaling.sql
-- Restore candidate venue scaling with p_limit in get_discovery_feed_by_location so small
-- preview calls (p_limit = 10) scan 30 nearby venues instead of 250, and full calls (p_limit = 100)
-- cap at 150 candidate venues.
-- Rollback: supabase/rollbacks/20261224130000_discovery_feed_candidate_scaling.down.sql

do $patch$
declare
  v_def text := pg_get_functiondef(
    'public.get_discovery_feed_by_location(text,double precision,double precision,integer,integer,text)'::regprocedure
  );
  v_old constant text := 'v_candidate_limit integer := least(greatest(v_limit * 3, 250), 250);';
  v_new constant text := 'v_candidate_limit integer := least(greatest(v_limit * 3, 30), 150);';
begin
  if strpos(v_def, v_new) > 0 then
    raise notice 'discovery feed candidate scaling already applied';
    return;
  end if;
  if strpos(v_def, v_old) = 0 then
    raise exception 'get_discovery_feed_by_location is not the expected version; scaling patch not applied';
  end if;
  create table if not exists app_private.discovery_feed_scaling_backup (
    saved_at timestamptz primary key default now(),
    definition text not null
  );
  insert into app_private.discovery_feed_scaling_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
