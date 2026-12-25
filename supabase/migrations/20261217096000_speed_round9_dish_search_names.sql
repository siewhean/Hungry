-- smoke: supabase/smoke/speed_round9_dish_search_names.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 9 (thread "Speed up data loading across the Hungry app").
--
-- 1. Old catalog releases are removed sooner. The removal job ran once an hour and removed one
--    release per run, while the catalog was published several times an hour, so five full copies
--    piled up (1.4 million dish cards). Every search index covers all stored copies, so each extra
--    copy makes searches read more. The job now runs every 10 minutes with the same rules as before:
--    never the active release, the newest retired one stays, nothing while a release is being built.
--
-- 2. Dish search checks each distinct dish name once. For "chicken rice" it checked and scored every
--    dish whose own name or food type matched (about 7,000 on the test copy) before building its list,
--    and scoring is most of its cost. Now the words are checked and scored once per distinct dish
--    name and food type, from the per-name list that round 8 added for stall search (about 900 names
--    for chicken rice); the stalls that sell a matching dish come from the same list. A dish whose
--    name or food type holds every word takes its name's score as it is: its stall or building name
--    could only add to a word that its own fields miss, and here they miss none. Other dishes in the
--    list (matching through the stall or building name) are scored one by one, as before. The list
--    itself, ranking, filters, pages and counts are unchanged; the applying transaction compares
--    answers before and after and changes nothing if any differs. Dish search also stops using
--    just-in-time compilation (as stall search already does): when it kicks in it adds about a
--    second of compiling and never helps these queries.
-- Rollback: supabase/rollbacks/20261217096000_speed_round9_dish_search_names.down.sql.

-- Check first that dish search is at round 4 (or already at round 9) and that the round 8 list exists.
do $check$
declare v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
begin
  if to_regclass('public.catalog_dish_search_names') is null then
    raise exception 'the per-name list from round 8 is missing (apply round 8 first); round 9 not applied';
  end if;
  if strpos(v_def, 'name_pairs as materialized') = 0 and strpos(v_def, 'name_hits as materialized') = 0 then
    raise exception 'dish search is not at round 4; round 9 not applied';
  end if;
end
$check$;

-- 1. Remove old releases every 10 minutes (was hourly at :20).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'catalog-prune-old-releases') then
      perform cron.unschedule('catalog-prune-old-releases');
    end if;
    perform cron.schedule(
      'catalog-prune-old-releases',
      '*/10 * * * *',
      'select app_private.catalog_prune_old_releases()'
    );
  end if;
end;
$$;

-- 2. Dish search checks each distinct dish name once.
do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  -- The round 4 word step and candidate source, exactly as they are now.
  v_old1 text := $old$  with name_hits as materialized (
    -- Dishes whose own name or food type passes the word filter, scored once here (all fields) and
    -- reused by the candidates below instead of being scored a second time.
    select d2.id, d2.venue_id,
      app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, d2.name, d2.food_type, d2.venue_name, d2.building_name) as scores
    from public.catalog_raw_dish_cards d2
    where v_n > 0 and d2.release_id = v_release
      and (v_n < 1 or d2.name ilike any(v_pat1) or d2.food_type ilike any(v_pat1) or v_tok1 <% d2.name or v_tok1 <% d2.food_type)
      and (v_n < 2 or d2.name ilike any(v_pat2) or d2.food_type ilike any(v_pat2) or v_tok2 <% d2.name or v_tok2 <% d2.food_type)
      and (v_n < 3 or d2.name ilike any(v_pat3) or d2.food_type ilike any(v_pat3) or v_tok3 <% d2.name or v_tok3 <% d2.food_type)
      and (v_n < 4 or d2.name ilike any(v_pat4) or d2.food_type ilike any(v_pat4) or v_tok4 <% d2.name or v_tok4 <% d2.food_type)
  ), name_hit_venues as materialized (
    -- Stalls with a dish that matches every word by its own name or food type ([1] reads dish fields only).
    select distinct h.venue_id from name_hits h where h.scores[1] > 0
  ), candidates as materialized (
$old$;
  v_new1 text := $new$  with name_pairs as materialized (
    -- The release's distinct dish names and food types whose own words match every query word (round 9):
    -- checked and scored once per name and food type (dish fields only) instead of once per dish.
    -- When every word is found in the dish fields, a dish's score can never be raised by its stall or
    -- building name (those count 0.4 or less of a word, a dish field match at least 0.6 of it), so
    -- its dishes take this score as it is (final_score); otherwise each dish is scored on its own below.
    select n.name, n.food_type, n.venue_ids, s.scores,
      s.scores[1] > 0 and (select 0.4 * max(w) < 0.6 * min(w) from unnest(v_weights) as w) as final_score
    from public.catalog_dish_search_names n -- one row per distinct dish name and food type (round 8)
    cross join lateral (
      select app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, n.name, n.food_type, null, null) as scores
      offset 0
    ) s
    where v_n > 0 and n.release_id = v_release
      and (v_n < 1 or n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type)
      and (v_n < 2 or n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type)
      and (v_n < 3 or n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type)
      and (v_n < 4 or n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type)
  ), name_hit_venues as materialized (
    -- Stalls with a dish that matches every word by its own name or food type ([1] reads dish fields only).
    select distinct u.venue_id from name_pairs p cross join lateral unnest(p.venue_ids) as u(venue_id) where p.scores[1] > 0
  ), candidates as materialized (
$new$;
  v_old2 text := $old$    from public.catalog_raw_dish_cards c
    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join name_hits hs on hs.id = c.id
    left join public.dishes d on v_halal_filter and d.id = c.id
    cross join lateral (
      select case when v_n = 0 then array[0, 0]::double precision[]
        when hs.id is not null then hs.scores
        else app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, c.name, c.food_type, c.venue_name, c.building_name) end as scores
      offset 0 -- keeps the planner from inlining the match once per use of m.scores
    ) m
$old$;
  v_new2 text := $new$    from public.catalog_raw_dish_cards c
    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join name_pairs hs on hs.final_score and hs.name = c.name and hs.food_type is not distinct from c.food_type
    left join public.dishes d on v_halal_filter and d.id = c.id
    cross join lateral (
      select case when v_n = 0 then array[0, 0]::double precision[]
        when hs.name is not null then hs.scores
        else app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, c.name, c.food_type, c.venue_name, c.building_name) end as scores
      offset 0 -- keeps the planner from inlining the match once per use of m.scores
    ) m
$new$;
begin
  if strpos(v_def, 'name_pairs as materialized') > 0 then
    raise notice 'round 9 dish search already applied';
    return;
  end if;
  if strpos(v_def, v_old1) = 0 or strpos(substr(v_def, strpos(v_def, v_old1) + 1), v_old1) > 0
     or strpos(v_def, v_old2) = 0 or strpos(substr(v_def, strpos(v_def, v_old2) + 1), v_old2) > 0 then
    raise exception 'catalog_raw_dishes_page is not the expected round 4 version; round 9 not applied';
  end if;
  create table if not exists app_private.speed_round9_dishes_backup (saved_at timestamptz primary key default clock_timestamp(), definition text not null);
  revoke all on table app_private.speed_round9_dishes_backup from public, anon, authenticated;
  insert into app_private.speed_round9_dishes_backup (definition) values (v_def);
  execute replace(replace(v_def, v_old1, v_new1), v_old2, v_new2);
end
$patch$;

alter function public.catalog_raw_dishes_page(text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text)
  set jit = off;

notify pgrst, 'reload schema';
