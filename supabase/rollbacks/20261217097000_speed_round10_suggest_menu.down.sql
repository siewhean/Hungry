-- down-loses-data: removes only app_private.speed_round10_backup (copies of the two bodies restored just above); the slim search table is refilled from the dish cards, not lost.
-- Undoes 20261217097000_speed_round10_suggest_menu: restores the suggestion and stall menu bodies saved
-- just before round 10 changed them, removes the menu order helper and the (release, food type) index,
-- and, if round 10 retired the round 6 slim search table, refills it from the dish cards and switches
-- its copy triggers back on (publishing and release removal wait while that runs).
-- ops/oci/hungry-prod/speed-20261216/undo10.sql drops the index CONCURRENTLY first, so the drop below
-- is then a no-op and searches are not held up.
do $$
declare v_def text;
begin
  if strpos(pg_get_functiondef('public.catalog_suggest(text,integer)'::regprocedure), 'distinct food types of the release (round 10)') > 0 then
    if to_regclass('app_private.speed_round10_backup') is null then
      raise exception 'no saved catalog_suggest body found';
    end if;
    select definition into v_def from app_private.speed_round10_backup where fn = 'catalog_suggest' order by saved_at desc limit 1;
    if v_def is null then raise exception 'no saved catalog_suggest body found'; end if;
    execute v_def;
  end if;
  if strpos(pg_get_functiondef('app_private.stall_menu_rows(text,double precision,text,integer,boolean)'::regprocedure), 'app_private.stall_menu_order_r10') > 0 then
    if to_regclass('app_private.speed_round10_backup') is null then
      raise exception 'no saved stall_menu_rows body found';
    end if;
    select definition into v_def from app_private.speed_round10_backup where fn = 'stall_menu_rows' order by saved_at desc limit 1;
    if v_def is null then raise exception 'no saved stall_menu_rows body found'; end if;
    execute v_def;
  end if;
end $$;
drop function if exists app_private.stall_menu_order_r10(text, double precision, text);
drop index if exists public.catalog_raw_dish_cards_release_food_type_idx;

-- The slim search table: refill and switch its copy triggers back on if round 10 switched them off.
do $$
begin
  if to_regclass('public.catalog_dish_search_terms') is not null
     and exists (select 1 from pg_trigger where tgrelid = 'public.catalog_raw_dish_cards'::regclass
                   and tgname in ('catalog_dish_search_terms_ins', 'catalog_dish_search_terms_upd', 'catalog_dish_search_terms_del')
                   and tgenabled = 'D') then
    lock table public.catalog_releases, public.catalog_raw_dish_cards in share row exclusive mode;
    truncate public.catalog_dish_search_terms;
    insert into public.catalog_dish_search_terms (release_id, id, venue_id, name, food_type)
    select c.release_id, c.id, c.venue_id, c.name, c.food_type
    from public.catalog_raw_dish_cards c;
    alter table public.catalog_raw_dish_cards enable trigger catalog_dish_search_terms_ins;
    alter table public.catalog_raw_dish_cards enable trigger catalog_dish_search_terms_upd;
    alter table public.catalog_raw_dish_cards enable trigger catalog_dish_search_terms_del;
    comment on table public.catalog_dish_search_terms is
      'Slim copy of catalog_raw_dish_cards (release, id, venue, name, food type) for stall search word matching. Kept in step by triggers on catalog_raw_dish_cards.';
    analyze public.catalog_dish_search_terms;
  end if;
end $$;
drop table if exists app_private.speed_round10_backup;
notify pgrst, 'reload schema';
