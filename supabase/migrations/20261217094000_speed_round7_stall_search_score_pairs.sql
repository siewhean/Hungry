-- smoke: supabase/smoke/speed_round7_stall_search_score_pairs.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 7 (thread "Speed up data loading across the Hungry app").
-- After round 6 the stall search dish word step reads little, but it still scored every matching
-- dish one by one: about 41,000 calls of catalog_dish_term_scores for "chicken rice" (1.1 s). The
-- score depends only on the dish's name and food type, and most matching dishes share them with
-- others (chain menus, "Chicken Rice" at many stalls): about 5,000 distinct pairs. The step now
-- scores each distinct pair once and gives each stall the best score of its dishes, as before.
-- Rollback: supabase/rollbacks/20261217094000_speed_round7_stall_search_score_pairs.down.sql.
do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
  v_start text := E'  with dish_term_hits as materialized (\n';
  v_end text := E'    group by dc.venue_id\n  ), food_matches as materialized (\n';
  v_i integer;
  v_j integer;
  v_old text;
  v_new text := $new$  with dish_term_hits as materialized (
    -- For each stall and query word: how well its best dish (name or food type) answers that word.
    -- Scored once per distinct name and food type (round 7), then the best per stall.
    with hit_rows as materialized (
      select dc.venue_id, dc.name, dc.food_type
      from public.catalog_dish_search_terms dc -- slim copy of the dish cards (round 6)
      where v_n > 0 and dc.release_id = v_release
        and (
          (v_n >= 1 and (dc.name ilike any(v_pat1) or dc.food_type ilike any(v_pat1) or v_tok1 <% dc.name or v_tok1 <% dc.food_type))
          or (v_n >= 2 and (dc.name ilike any(v_pat2) or dc.food_type ilike any(v_pat2) or v_tok2 <% dc.name or v_tok2 <% dc.food_type))
          or (v_n >= 3 and (dc.name ilike any(v_pat3) or dc.food_type ilike any(v_pat3) or v_tok3 <% dc.name or v_tok3 <% dc.food_type))
          or (v_n >= 4 and (dc.name ilike any(v_pat4) or dc.food_type ilike any(v_pat4) or v_tok4 <% dc.name or v_tok4 <% dc.food_type))
        )
    ), pair_scores as materialized (
      select p.name, p.food_type, coalesce(p.food_type, E'\x01') as food_type_key,
        app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, p.name, p.food_type) as s
      from (select distinct h.name, h.food_type from hit_rows h) p
    )
    select h.venue_id, array[max(t.s[1]), max(t.s[2]), max(t.s[3]), max(t.s[4])] as scores
    from hit_rows h
    join pair_scores t on t.name = h.name and t.food_type_key = coalesce(h.food_type, E'\x01')
    group by h.venue_id
  ), food_matches as materialized (
$new$;
begin
  if strpos(v_def, 'Scored once per distinct name and food type (round 7)') > 0 then
    raise notice 'round 7 already applied';
    return;
  end if;
  v_i := strpos(v_def, v_start);
  v_j := strpos(v_def, v_end);
  if v_i = 0 or v_j = 0 or v_j < v_i
     or strpos(substr(v_def, v_i + 1), v_start) > 0
     or strpos(substr(v_def, v_j + 1), v_end) > 0 then
    raise exception 'catalog_raw_venues_page is not the expected version; round 7 not applied';
  end if;
  v_old := substr(v_def, v_i, v_j + length(v_end) - v_i);
  if strpos(v_old, 'from public.catalog_dish_search_terms dc') = 0 or strpos(v_old, 'catalog_dish_term_scores') = 0 then
    raise exception 'stall search word step is not the round 6 version; round 7 not applied';
  end if;
  create table if not exists app_private.speed_round7_venues_backup (saved_at timestamptz primary key default now(), definition text not null);
  insert into app_private.speed_round7_venues_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
