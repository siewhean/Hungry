-- Undoes 20261217093000_speed_round6_stall_search_terms.
-- down-loses-data: drops derived search index table catalog_dish_search_terms which can be rebuilt from catalog_raw_dish_cards
do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
  v_new text := E'    from public.catalog_dish_search_terms dc -- slim copy of the dish cards (round 6)\n';
  v_old text := E'    from public.catalog_raw_dish_cards dc\n';
begin
  if strpos(v_def, v_new) > 0 then
    execute replace(v_def, v_new, v_old);
  end if;
end
$patch$;
drop trigger if exists catalog_dish_search_terms_ins on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_terms_upd on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_terms_del on public.catalog_raw_dish_cards;
drop function if exists app_private.catalog_dish_search_terms_sync();
drop table if exists public.catalog_dish_search_terms;
notify pgrst, 'reload schema';
