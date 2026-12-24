-- Undoes 20261216231000_catalog_release_retention: stops the hourly removal of old releases.
-- Releases it already removed cannot come back; a publish rebuilds the current catalog at any time.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases') then
    perform cron.unschedule('catalog-prune-old-releases');
  end if;
end;
$$;
drop function if exists app_private.catalog_prune_old_releases();
