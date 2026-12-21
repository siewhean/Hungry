-- smoke: supabase/smoke/dish_search_round15.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed round 15 (thread "Speed up data loading across the Hungry app"; owner's yes, Dec 21).
--
-- A "chicken rice" dish search took about 0.9 s in the database (Dec 21 check). Two causes:
-- 1. The word indexes on dish cards cover every stored catalog copy, and the server keeps the
--    previous copy after each publish, so the search also fetched the old copy's matching cards
--    (17,506 table pages, 24,199 cards thrown away) before keeping the active ones. New word indexes
--    start with the catalog copy (btree_gin), so only the active copy's cards are fetched.
-- 2. The round 13 and 14 grouping (one card per dish per chain) sorted every matching card in full.
--    It now picks the kept cards on their narrow keys, then takes those cards.
-- Stall search gets the same release-first word indexes on its per-name list (no change to its code).
-- Ranking, filters, grouping, pages and counts are unchanged; the applying transaction compares
-- answers before and after. The old word indexes stay (other reads may use them).
-- Rollback: supabase/rollbacks/20261218140000_dish_search_round15.down.sql.

create extension if not exists btree_gin with schema extensions;
create index if not exists catalog_raw_dish_cards_release_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, name gin_trgm_ops);
create index if not exists catalog_raw_dish_cards_release_food_type_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, food_type gin_trgm_ops) where food_type is not null;
create index if not exists catalog_raw_dish_cards_release_venue_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, venue_name gin_trgm_ops);
create index if not exists catalog_raw_dish_cards_release_building_name_trgm_idx
  on public.catalog_raw_dish_cards using gin (release_id, building_name gin_trgm_ops) where building_name is not null;
-- The per-name list that stall and dish search check first (round 8) has the same problem.
create index if not exists catalog_dish_search_names_release_name_trgm_idx
  on public.catalog_dish_search_names using gin (release_id, name gin_trgm_ops) with (fastupdate = off);
create index if not exists catalog_dish_search_names_release_food_type_trgm_idx
  on public.catalog_dish_search_names using gin (release_id, food_type gin_trgm_ops) with (fastupdate = off);

create table if not exists app_private.dish_search_round15_backup (
  saved_at timestamptz not null default now(),
  definition text not null
);
revoke all on table app_private.dish_search_round15_backup from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  v_old text := $o$  ), one_per_brand as materialized (
    -- One card per dish per chain: of the chain's outlets with the same dish, only the closest is
    -- listed (halal-confirmed first when filtering for halal).
    select distinct on (b.k_brand, k.k_dish) c.*
    from candidates c
    join dish_keys k on k.id = c.id
    join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
    order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
$o$;
  v_new text := $n$  ), kept_ids as materialized (
    -- One card per dish per chain: of the chain's outlets with the same dish, only the closest is
    -- listed (halal-confirmed first when filtering for halal). Chosen on the narrow keys only, so the
    -- full cards are not sorted (round 15).
    select distinct on (b.k_brand, k.k_dish) c.id
    from candidates c
    join dish_keys k on k.id = c.id
    join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
    order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
  ), one_per_brand as materialized (
    select c.* from candidates c where c.id in (select id from kept_ids)
$n$;
begin
  if strpos(v_def, 'kept_ids as materialized') > 0 then
    raise notice 'dish search already groups on narrow keys; nothing to do';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'dish search does not have the round 14 grouping exactly once (apply round 14 first, or it was changed by someone else); nothing was changed';
  end if;
  insert into app_private.dish_search_round15_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
