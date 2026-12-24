-- Undoes 20261217091000_speed_round4_dish_search.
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
  if strpos(v_def, 'name_hits as materialized') = 0 then raise notice 'round 4 not present'; return; end if;
  if (length(v_def) - length(replace(v_def, b1, ''))) / length(b1) <> 1
     or (length(v_def) - length(replace(v_def, b2, ''))) / length(b2) <> 1
     or (length(v_def) - length(replace(v_def, b3, ''))) / length(b3) <> 1
     or (length(v_def) - length(replace(v_def, b4, ''))) / length(b4) <> 1 then
    raise exception 'catalog_raw_dishes_page round 4 text not found; undo not applied';
  end if;
  v_new := replace(replace(replace(replace(v_def, b1, a1), b2, a2), b3, a3), b4, a4);
  execute v_new;
end
$patch$;
notify pgrst, 'reload schema';
