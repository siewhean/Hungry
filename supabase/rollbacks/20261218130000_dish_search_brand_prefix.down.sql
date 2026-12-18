-- Undo round 14: dish search groups by the exact stall name again (round 13), from the saved body.
do $$
declare v_def text;
begin
  select definition into v_def from app_private.dish_search_brand_prefix_backup order by saved_at desc limit 1;
  if v_def is null then
    raise exception 'no saved dish search body in app_private.dish_search_brand_prefix_backup; nothing was changed';
  end if;
  execute v_def;
end;
$$;
notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261218130000';
