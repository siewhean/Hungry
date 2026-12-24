-- Undoes 20261217096000_speed_round9_dish_search_names: restores the dish search body saved just
-- down-loses-data: drops derived dish search name index table which can be rebuilt from catalog_raw_dish_cards
-- before round 9 changed it (with its settings, so just-in-time compilation is as before), and runs
-- the removal of old releases hourly at :20 again.
do $$
declare v_def text;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_dishes_page'::regproc), 'name_pairs as materialized') > 0 then
    if to_regclass('app_private.speed_round9_dishes_backup') is null then
      raise exception 'no saved dish search body found';
    end if;
    select definition into v_def from app_private.speed_round9_dishes_backup order by saved_at desc limit 1;
    if v_def is null then raise exception 'no saved dish search body found'; end if;
    execute v_def;
  end if;
end $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases') then
      perform cron.unschedule('catalog-prune-old-releases');
    end if;
    perform cron.schedule(
      'catalog-prune-old-releases',
      '20 * * * *',
      'select app_private.catalog_prune_old_releases()'
    );
  end if;
end;
$$;
drop table if exists app_private.speed_round9_dishes_backup;
notify pgrst, 'reload schema';
