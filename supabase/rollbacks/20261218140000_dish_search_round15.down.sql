-- Undo round 15: dish search sorts the full cards again (round 14), from the saved body.
-- The new word indexes are dropped by undo15.sql (concurrently, outside this transaction).
do $$
declare v_def text;
begin
  select definition into v_def from app_private.dish_search_round15_backup order by saved_at desc limit 1;
  if v_def is null then
    raise exception 'no saved dish search body in app_private.dish_search_round15_backup; nothing was changed';
  end if;
  execute v_def;
end;
$$;
notify pgrst, 'reload schema';
delete from supabase_migrations.schema_migrations where version = '20261218140000';
