-- smoke: supabase/smoke/stall_search_round16.sql
-- Speed round 16, stall search: score only the pairs of word and text that match.
--
-- A "chicken rice" stall search spends about half its time scoring dish names (247 of 543 ms on
-- 8,338 names, live plan, Dec 22) and more scoring stalls. Every name and stall was scored against
-- every query word by a PL/pgSQL function, mostly to find that a word is not there. The word
-- indexes already say which texts can match a word, so only those pairs are scored now, in plain SQL.
-- Same words, thresholds, weights, ranking, filters, counts and cursors. Independent of the dish
-- search change. No index, table, grant or rate limit changes (same function, same arguments).
-- Rollback: supabase/rollbacks/20261223091000_stall_search_round16.down.sql (the same edits in reverse).

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
  -- live text, round 16 text, and so on
  v_edits text[] := array[
    $o0$  with dish_term_hits as materialized (
    -- For each stall and query word: how well its best dish (name or food type) answers that word.
    -- Checked and scored once per distinct name and food type of the release (round 8), then the best per stall.
    with name_hits as materialized (
      select n.venue_ids,
        app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, n.name, n.food_type) as s
      from public.catalog_dish_search_names n -- one row per distinct dish name and food type (round 8)
      where v_n > 0 and n.release_id = v_release
        and (
          (v_n >= 1 and (n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type))
          or (v_n >= 2 and (n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type))
          or (v_n >= 3 and (n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type))
          or (v_n >= 4 and (n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type))
        )
    )
    select u.venue_id, array[max(h.s[1]), max(h.s[2]), max(h.s[3]), max(h.s[4])] as scores
    from name_hits h
    cross join lateral unnest(h.venue_ids) as u(venue_id)
    group by u.venue_id
$o0$,
    $n0$  with words as materialized (
    -- One row per spelling of each query word. The word as typed (is_typed) may match by likeness alone;
    -- its other spellings only count for a dish or stall that also contains one of them or is like the typed word.
    select w.slot, w.variant, w.weight, '%' || w.variant || '%' as pattern,
      coalesce(w.variant = (array[v_tok1, v_tok2, v_tok3, v_tok4])[w.slot], false) as is_typed
    from unnest(v_slots, v_variants, v_weights) as w(slot, variant, weight)
    where v_n > 0
  ), dish_pairs as materialized (
    -- Round 16: only the (spelling, dish name) pairs the word indexes return are scored. Every other pair
    -- scores 0: a score needs a likeness of 0.6 (the %> test) or the spelling inside the text (the ilike test).
    select n.name_key, n.venue_ids, w.slot, w.weight, w.variant, lower(n.name) as name, lower(n.food_type) as food_type,
      (w.is_typed or n.name ilike w.pattern or n.food_type ilike w.pattern) is true as counts
    from words w
    cross join lateral (
      select x.name_key, x.venue_ids, x.name, x.food_type
      from public.catalog_dish_search_names x -- one row per distinct dish name and food type (round 8)
      where x.release_id = v_release
        and (x.name ilike w.pattern or x.food_type ilike w.pattern or x.name %> w.variant or x.food_type %> w.variant)
        and length(w.variant) > 2
      union all -- the word indexes hold three-letter pieces, so for "o" in "kopi o" reading the list is cheaper
      select x.name_key, x.venue_ids, x.name, x.food_type
      from public.catalog_dish_search_names x
      where x.release_id = v_release and length(w.variant) <= 2
        and (x.name || '' ilike w.pattern or x.food_type || '' ilike w.pattern or word_similarity(w.variant, x.name) >= 0.6 or word_similarity(w.variant, x.food_type) >= 0.6)
      offset 0 -- one lookup per spelling, never a full read compared with every spelling
    ) n
  ), dish_scores as materialized (
    -- For each stall and query word: how well its best dish (name or food type) answers that word.
    select u.venue_id, p.slot, max(greatest(a.score, b.score) * p.weight) as score
    from dish_pairs p
    cross join lateral (select word_similarity(p.variant, p.name)::double precision as x offset 0) nx
    cross join lateral (select case when nx.x >= 0.6 then nx.x when strpos(p.name, p.variant) > 0 and app_private.catalog_starts_word(p.name, p.variant) then 0.6 else 0 end::double precision as score offset 0) a
    cross join lateral (
      select case when a.score < 1 and p.food_type is not null then word_similarity(p.variant, p.food_type)::double precision end as x offset 0
    ) fx
    cross join lateral (
      select case when fx.x is null then 0 else case when fx.x >= 0.6 then fx.x when strpos(p.food_type, p.variant) > 0 and app_private.catalog_starts_word(p.food_type, p.variant) then 0.6 else 0 end end::double precision as score offset 0
    ) b
    cross join lateral unnest(p.venue_ids) as u(venue_id)
    where (p.counts or p.name_key in (select z.name_key from dish_pairs z where z.counts))
      and (a.score > 0 or b.score > 0)
    group by u.venue_id, p.slot
$n0$,
    $o1$  ), word1 as materialized (
    -- Stalls that can answer word 1: a dish of theirs matches it, or their name or building is near it.
    -- Each column is its own query so the trigram indexes on name and building_name are used.
    select dth.venue_id as id from dish_term_hits dth where v_n >= 1 and dth.scores[1] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and c.name ilike any(v_pat1)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and v_tok1 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and c.building_name ilike any(v_pat1)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 1 and c.release_id = v_release and v_tok1 <% c.building_name
  ), word2 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 2 and dth.scores[2] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and c.name ilike any(v_pat2)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and v_tok2 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and c.building_name ilike any(v_pat2)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 2 and c.release_id = v_release and v_tok2 <% c.building_name
  ), word3 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 3 and dth.scores[3] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and c.name ilike any(v_pat3)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and v_tok3 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and c.building_name ilike any(v_pat3)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 3 and c.release_id = v_release and v_tok3 <% c.building_name
  ), word4 as materialized (
    select dth.venue_id as id from dish_term_hits dth where v_n >= 4 and dth.scores[4] > 0
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and c.name ilike any(v_pat4)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and v_tok4 <% c.name
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and c.building_name ilike any(v_pat4)
    union select c.id from public.catalog_raw_venue_cards c where v_n >= 4 and c.release_id = v_release and v_tok4 <% c.building_name
  ), matching_ids as materialized (
    -- Every word must be answered. Only these stalls are scored below.
    select w1.id from word1 w1
    where v_n >= 1
      and (v_n < 2 or w1.id in (select id from word2))
      and (v_n < 3 or w1.id in (select id from word3))
      and (v_n < 4 or w1.id in (select id from word4))
$o1$,
    $n1$  ), text_pairs as materialized (
    -- The same for the stall's own name and its building (which counts 0.3 of a name match).
    select c.id, w.slot, w.weight, w.variant, lower(c.name) as name, lower(c.building_name) as building_name,
      (w.is_typed or c.name ilike w.pattern or c.building_name ilike w.pattern) is true as counts
    from words w
    cross join lateral (
      select x.id, x.name, x.building_name
      from public.catalog_raw_venue_cards x
      where x.release_id = v_release
        and (x.name ilike w.pattern or x.building_name ilike w.pattern or x.name %> w.variant or x.building_name %> w.variant)
        and length(w.variant) > 2
      union all
      select x.id, x.name, x.building_name
      from public.catalog_raw_venue_cards x
      where x.release_id = v_release and length(w.variant) <= 2
        and (x.name || '' ilike w.pattern or x.building_name || '' ilike w.pattern or word_similarity(w.variant, x.name) >= 0.6 or word_similarity(w.variant, x.building_name) >= 0.6)
      offset 0
    ) c
  ), word_scores as materialized (
    -- counts: this row alone lets the stall answer the word; score: how well (a dish counts 0.8 of a name match).
    select s.venue_id as id, s.slot, 0.8 * s.score as score, true as counts from dish_scores s
    union all
    select p.id, p.slot, greatest(a.score * p.weight, 0.3 * b.score * p.weight), p.counts
    from text_pairs p
    cross join lateral (select word_similarity(p.variant, p.name)::double precision as x offset 0) nx
    cross join lateral (select case when nx.x >= 0.6 then nx.x when strpos(p.name, p.variant) > 0 and app_private.catalog_starts_word(p.name, p.variant) then 0.6 else 0 end::double precision as score offset 0) a
    cross join lateral (
      select case when p.building_name is not null then word_similarity(p.variant, p.building_name)::double precision end as x offset 0
    ) bx
    cross join lateral (
      select case when bx.x is null then 0 else case when bx.x >= 0.6 then bx.x when strpos(p.building_name, p.variant) > 0 and app_private.catalog_starts_word(p.building_name, p.variant) then 0.6 else 0 end end::double precision as score offset 0
    ) b
  ), stall_scores as materialized (
    -- Every word must be answered; the score is the mean. Only these stalls are read below.
    select t.id, (t.b1 + t.b2 + t.b3 + t.b4) / v_n as score
    from (
      select s.id,
        coalesce(max(s.score) filter (where s.slot = 1), 0) as b1, coalesce(max(s.score) filter (where s.slot = 2), 0) as b2,
        coalesce(max(s.score) filter (where s.slot = 3), 0) as b3, coalesce(max(s.score) filter (where s.slot = 4), 0) as b4,
        count(distinct s.slot) filter (where s.counts) as answered
      from word_scores s
      group by s.id
    ) t
    where t.answered = v_n and (v_n < 1 or t.b1 > 0) and (v_n < 2 or t.b2 > 0) and (v_n < 3 or t.b3 > 0) and (v_n < 4 or t.b4 > 0)
$n1$,
    $o2$    left join dish_term_hits dth on dth.venue_id = c.id
$o2$,
    $n2$    left join stall_scores ss on ss.id = c.id
$n2$,
    $o3$      select case when v_n = 0 then 0::double precision
        else app_private.catalog_venue_match(v_slots, v_variants, v_weights, v_n, c.name, c.building_name, dth.scores) end as score
      offset 0 -- keeps the planner from inlining the match once per use of m.score
    ) m
$o3$,
    $n3$      select case when v_n = 0 then 0::double precision else ss.score end as score
    ) m
$n3$,
    $o4$      and (v_n = 0 or c.id in (select id from matching_ids))
      and (v_n = 0 or m.score > 0)
$o4$,
    $n4$      and (v_n = 0 or c.id in (select id from stall_scores))
$n4$
  ];
begin
  if strpos(v_def, 'stall_scores as materialized') > 0 then
    raise notice 'stall search already scores matching pairs only; nothing to do';
    return;
  end if;
  for i in 1..cardinality(v_edits) by 2 loop
    if (length(v_def) - length(replace(v_def, v_edits[i], ''))) / length(v_edits[i]) <> 1 then
      raise exception 'stall search does not contain edit % exactly once (it was changed by someone else); nothing was changed', (i + 1) / 2;
    end if;
    v_def := replace(v_def, v_edits[i], v_edits[i + 1]);
  end loop;
  execute v_def;
end
$patch$;
notify pgrst, 'reload schema';
