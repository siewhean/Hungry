-- Smoke for 20261217097000_speed_round10_suggest_menu: suggestions read the (release, food type)
-- index, stall menu pages read in page order, the round 6 slim table is either retired cleanly or
-- untouched, and both answer as a diner.
\set ON_ERROR_STOP on
do $$
declare v_valid boolean; v_disabled integer; v_rows bigint; v_same boolean;
begin
  if strpos(pg_get_functiondef('public.catalog_suggest(text,integer)'::regprocedure), 'distinct food types of the release (round 10)') = 0 then
    raise exception 'round 10 change missing from catalog_suggest';
  end if;
  if strpos(pg_get_functiondef('app_private.stall_menu_rows(text,double precision,text,integer,boolean)'::regprocedure), 'app_private.stall_menu_order_r10') = 0 then
    raise exception 'round 10 change missing from app_private.stall_menu_rows';
  end if;
  select i.indisvalid into v_valid from pg_index i where i.indexrelid = to_regclass('public.catalog_raw_dish_cards_release_food_type_idx');
  if v_valid is not true then
    raise exception 'index catalog_raw_dish_cards_release_food_type_idx is missing or not ready';
  end if;
  select strpos(pg_get_functiondef('app_private.stall_menu_rows(text,double precision,text,integer,boolean)'::regprocedure),
           md5(concat_ws('|', f.prosrc, f.prolang::text, f.prosecdef::text, f.provolatile::text, f.proretset::text,
             coalesce(f.proconfig::text, ''), coalesce(f.proallargtypes::text, ''), coalesce(f.proargmodes::text, ''), coalesce(f.proargnames::text, '')))) > 0
  into v_same
  from pg_proc f where f.oid = 'public.get_dish_detail(text)'::regprocedure;
  if v_same then
    raise notice 'stall menu pages read the dish detail in one query (get_dish_detail unchanged since round 10)';
  else
    raise notice 'get_dish_detail changed since round 10: stall menu pages call it once per dish (same answers, slower)';
  end if;
  if to_regclass('public.catalog_dish_search_terms') is not null then
    select count(*) into v_disabled from pg_trigger
    where tgrelid = 'public.catalog_raw_dish_cards'::regclass and tgenabled = 'D'
      and tgname in ('catalog_dish_search_terms_ins', 'catalog_dish_search_terms_upd', 'catalog_dish_search_terms_del');
    select count(*) into v_rows from (select 1 from public.catalog_dish_search_terms limit 1) x;
    if v_disabled = 3 and v_rows = 0 then
      raise notice 'round 6 slim search table retired (copy triggers off, empty)';
    elsif v_disabled = 0 then
      raise notice 'round 6 slim search table kept and maintained';
    else
      raise exception 'round 6 slim search table half retired (% triggers off, % rows)', v_disabled, v_rows;
    end if;
  end if;
end $$;
begin;
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
set local role authenticated;
\timing on
select jsonb_array_length(public.catalog_suggest('chick', 8)) as suggestions;
select jsonb_array_length(public.catalog_suggest('chick', 8)) as suggestions_again;
select jsonb_array_length(m.dishes) as menu_dishes, m.next_cursor is not null as has_next_page
from public.get_stall_menu_page((select d.venue_id from public.dishes d where d.venue_id is not null group by d.venue_id order by count(*) desc limit 1), null, 20) m;
\timing off
rollback;
\echo 'SPEED ROUND 10 SMOKE OK'
