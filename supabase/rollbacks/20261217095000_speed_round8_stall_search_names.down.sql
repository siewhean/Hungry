-- Undoes 20261217095000_speed_round8_stall_search_names: restores the stall search body saved just
-- down-loses-data: drops derived search name index table which can be rebuilt from catalog_raw_dish_cards
-- before round 8 changed it, then removes the per-name table, its triggers and helpers.
-- Round 7's stall search (restored below) reads the round 6 slim search table, which round 10
-- retires: refuse while it is retired (undo round 10 first).
do $$
begin
  if to_regclass('public.catalog_dish_search_terms') is null
     or exists (select 1 from pg_trigger where tgrelid = 'public.catalog_raw_dish_cards'::regclass
                  and tgname like 'catalog_dish_search_terms%' and tgenabled = 'D') then
    raise exception 'round 10 retired the slim search table that round 7 reads: undo round 10 first';
  end if;
end $$;
do $$
declare v_def text;
begin
  if strpos(pg_get_functiondef('public.catalog_raw_venues_page'::regproc), 'one row per distinct dish name and food type (round 8)') > 0 then
    if to_regclass('app_private.speed_round8_venues_backup') is null then
      raise exception 'no saved stall search body found';
    end if;
    select definition into v_def from app_private.speed_round8_venues_backup order by saved_at desc limit 1;
    if v_def is null then raise exception 'no saved stall search body found'; end if;
    execute v_def;
  end if;
end $$;
drop trigger if exists catalog_dish_search_names_ins on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_names_upd on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_names_del on public.catalog_raw_dish_cards;
drop function if exists app_private.catalog_dish_search_names_sync();
drop table if exists public.catalog_dish_search_names;
drop function if exists app_private.catalog_dish_name_key(text, text);
drop table if exists app_private.speed_round8_venues_backup;
notify pgrst, 'reload schema';
