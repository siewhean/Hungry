-- Undoes 20261217094000_speed_round7_stall_search_score_pairs: restores the stall search body saved before it.
do $$
declare v_def text;
begin
  select definition into v_def from app_private.speed_round7_venues_backup order by saved_at limit 1;
  if v_def is null then raise exception 'no saved stall search body found'; end if;
  execute v_def;
end $$;
notify pgrst, 'reload schema';
