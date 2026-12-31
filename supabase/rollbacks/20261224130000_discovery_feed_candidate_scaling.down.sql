-- expect-row-loss: app_private.discovery_feed_scaling_backup
-- down-loses-data: removes the temporary backup definition after restoring get_discovery_feed_by_location
do $restore$
declare
  v_def text;
begin
  if to_regclass('app_private.discovery_feed_scaling_backup') is null then
    return;
  end if;
  select definition into v_def
  from app_private.discovery_feed_scaling_backup
  order by saved_at desc
  limit 1;
  if v_def is not null then
    execute v_def;
    delete from app_private.discovery_feed_scaling_backup;
  end if;
end
$restore$;
