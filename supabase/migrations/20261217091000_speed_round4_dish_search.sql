-- smoke: supabase/smoke/speed_round4_dish_search.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 4 (thread "Speed up data loading across the Hungry app").
-- Dish search scored every dish whose own name matched the query twice: once to find stalls with a
-- matching dish (name_hit_venues) and again for the candidate list. Scoring runs a word similarity
-- loop per dish, so it is most of the cost. Those dishes are now scored once (name_hits) and the
-- candidates reuse the score. The first array value only reads the dish fields, so the stall test
-- gives the same answer. Test copy, 11 searches, pages 1 and 2 identical: chicken rice 665 to 545 ms,
-- noodle 262 to 173 ms, kopi 1107 to 855 ms.
-- Rollback: supabase/rollbacks/20261217091000_speed_round4_dish_search.down.sql.

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  v_new text;
  a1 text := $a$  with name_hit_venues as materialized (
    -- Stalls with a dish that matches every word by its own name or food type. The same word filter
    -- the candidates use, so the indexes narrow it to the dishes that can match; scoring only those.
    select distinct d2.venue_id
    from public.catalog_raw_dish_cards d2$a$;
  b1 text := $b$  with name_hits as materialized (
    -- Dishes whose own name or food type passes the word filter, scored once here (all fields) and
    -- reused by the candidates below instead of being scored a second time.
    select d2.id, d2.venue_id,
      app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, d2.name, d2.food_type, d2.venue_name, d2.building_name) as scores
    from public.catalog_raw_dish_cards d2$b$;
  a2 text := $a$      and (app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, d2.name, d2.food_type, null, null))[1] > 0
  ), candidates as materialized ($a$;
  b2 text := $b$  ), name_hit_venues as materialized (
    -- Stalls with a dish that matches every word by its own name or food type ([1] reads dish fields only).
    select distinct h.venue_id from name_hits h where h.scores[1] > 0
  ), candidates as materialized ($b$;
  a3 text := $a$    left join name_hit_venues nh on nh.venue_id = c.venue_id$a$;
  b3 text := $b$    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join name_hits hs on hs.id = c.id$b$;
  a4 text := $a$      select case when v_n = 0 then array[0, 0]::double precision[]
        else app_private.catalog_text_match$a$;
  b4 text := $b$      select case when v_n = 0 then array[0, 0]::double precision[]
        when hs.id is not null then hs.scores
        else app_private.catalog_text_match$b$;
begin
  if strpos(v_def, 'name_hits as materialized') > 0 then raise notice 'already patched'; return; end if;
  if (length(v_def) - length(replace(v_def, a1, ''))) / length(a1) <> 1
     or (length(v_def) - length(replace(v_def, a2, ''))) / length(a2) <> 1
     or (length(v_def) - length(replace(v_def, a3, ''))) / length(a3) <> 1
     or (length(v_def) - length(replace(v_def, a4, ''))) / length(a4) <> 1 then
    raise exception 'catalog_raw_dishes_page is not the expected version; round 4 not applied';
  end if;
  v_new := replace(replace(replace(replace(v_def, a1, b1), a2, b2), a3, b3), a4, b4);
  execute v_new;
end
$patch$;
notify pgrst, 'reload schema';
