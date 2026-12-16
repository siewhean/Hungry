-- Undo speed round 8: stall search reads the slim search rows again (round 7) and the per-name list is removed.
\set ON_ERROR_STOP on
\timing on
begin;
set local lock_timeout = '30s';
-- Round 7's stall search (restored below) reads the round 6 slim search table; round 10 retires that
-- table, so undo round 10 first.
do $$
begin
  if to_regclass('public.catalog_dish_search_terms') is null
     or exists (select 1 from pg_trigger where tgrelid = 'public.catalog_raw_dish_cards'::regclass
                  and tgname like 'catalog_dish_search_terms%' and tgenabled = 'D') then
    raise exception 'round 10 retired the slim search table that round 7 reads: run STEP=undo10 first; nothing was changed';
  end if;
end $$;
\ir 20261217095000_speed_round8_stall_search_names.down.sql
delete from supabase_migrations.schema_migrations where version = '20261217095000' and name = 'speed_round8_stall_search_names';
commit;
\echo 'ROUND 8 UNDONE'
