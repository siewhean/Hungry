-- Smoke for 20261216231000_catalog_release_retention: the prune function and its job exist, and the
-- function keeps the protected releases and removes an eligible one. The behaviour check runs in a
-- transaction that is rolled back, so no release is left behind.
\set ON_ERROR_STOP on
do $$
begin
  if to_regprocedure('app_private.catalog_prune_old_releases()') is null then raise exception 'prune function missing'; end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases') then
      raise exception 'prune job missing';
    end if;
  end if;
end $$;
select status, count(*) from public.catalog_releases group by status order by status;

begin;
-- The protected release is the oldest retired release, so without the keep-list it would be pruned
-- first. An eligible release sits between it and the newest retired release, which the prune always
-- keeps. The prune must delete the eligible release and keep the protected one.
do $$
declare
  v_protected uuid := 'f7f7b4e5-363f-4492-82ab-c5bbe8337c9f';
  v_eligible uuid := gen_random_uuid();
  v_newest uuid := gen_random_uuid();
  v_victim uuid;
begin
  -- If the protected release already exists, set its status and timestamp too, so it is the oldest.
  insert into public.catalog_releases (id, status, created_at)
    values (v_protected, 'retired', '0001-01-01')
    on conflict (id) do update set status = 'retired', created_at = excluded.created_at;
  insert into public.catalog_releases (id, status, created_at)
    values (v_eligible, 'retired', '0002-01-01');
  insert into public.catalog_releases (id, status, created_at)
    values (v_newest, 'retired', '0003-01-01');
  v_victim := app_private.catalog_prune_old_releases();
  if v_victim is distinct from v_eligible then
    raise exception 'prune returned % instead of the eligible release', v_victim;
  end if;
  if exists (select 1 from public.catalog_releases where id = v_eligible) then
    raise exception 'eligible release was not deleted';
  end if;
  if not exists (select 1 from public.catalog_releases where id = v_protected) then
    raise exception 'protected release was deleted by the prune';
  end if;
end $$;
rollback;

\echo 'RELEASE RETENTION SMOKE OK'
