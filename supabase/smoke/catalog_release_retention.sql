-- Smoke for 20261216231000_catalog_release_retention: the prune function and its hourly job exist.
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
\echo 'RELEASE RETENTION SMOKE OK'
