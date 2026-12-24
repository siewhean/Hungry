-- Undoes 20261217092000_speed_round5_home_feed: restores the Home feed body saved before the change.
do $$
declare v_def text;
begin
  select definition into v_def from app_private.speed_round5_feed_backup order by saved_at limit 1;
  if v_def is null then raise exception 'no saved Home feed body found'; end if;
  execute v_def;
end $$;
notify pgrst, 'reload schema';
