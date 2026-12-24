-- smoke: supabase/smoke/dish_search_round16.sql
-- Speed round 16, dish search: look up every query word in the word indexes, not just one.
--
-- "chicken rice" read 9,690 table pages and threw away 11,200 of 16,944 cards (live plan, Dec 22):
-- PostgreSQL never combines two index lookups that share a condition, and every word shared
-- "release_id = <active copy>". The release is now tested once per word, in a form of its own.
-- A partial index's own WHERE counts as a shared condition too, so the food type and building word
-- indexes are swapped for the same ones without "where ... is not null" (same size: empty values take
-- almost no room). They must be swapped, not added: with both there the planner still picks a partial
-- one and goes back to one word. On the live server build the new ones first with
-- ops/oci/hungry-prod/speed-20261223/indexes.sql (concurrently); then "create index" here does nothing.
-- The WHERE clause means the same, so results, order, counts and cursors are the same.
-- No table, trigger, grant or rate limit changes (same function, same arguments).
-- Rollback: supabase/rollbacks/20261223090000_dish_search_round16.down.sql (the same edits in reverse).

set local lock_timeout = '5s'; -- the drops below need a moment alone with the table; give up rather than queue
create index if not exists catalog_raw_dish_cards_release_food_type_word_idx
  on public.catalog_raw_dish_cards using gin (release_id, food_type gin_trgm_ops);
create index if not exists catalog_raw_dish_cards_release_building_name_word_idx
  on public.catalog_raw_dish_cards using gin (release_id, building_name gin_trgm_ops);
drop index if exists public.catalog_raw_dish_cards_release_food_type_trgm_idx;
drop index if exists public.catalog_raw_dish_cards_release_building_name_trgm_idx;

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  -- old text, new text, old text, new text, ...
  v_edits text[] := array[
    $o0$  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
begin
$o0$,
    $n0$  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
  -- Round 16: each query word tests the release with its own two arrays, all of which mean exactly
  -- "= v_release" (padding nulls never match). PostgreSQL refuses to combine two index lookups that
  -- share a condition, so with one shared release test it looked up a single word and read every
  -- card of it; with separate tests it looks up every word and reads only cards that match them all.
  v_rel1a uuid[]; v_rel1b uuid[]; v_rel2a uuid[]; v_rel2b uuid[];
  v_rel3a uuid[]; v_rel3b uuid[]; v_rel4a uuid[]; v_rel4b uuid[];
  v_by_word boolean := false;
begin
$n0$,
    $o1$  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), '')$o1$,
    $n1$  v_rel1a := array[v_release]; v_rel1b := array[v_release, null];
  v_rel2a := array[null, v_release]; v_rel2b := array[null, v_release, null];
  v_rel3a := array[null, null, v_release]; v_rel3b := array[null, null, v_release, null];
  v_rel4a := array[null, null, null, v_release]; v_rel4b := array[null, null, null, v_release, null];
  -- Only for two words or more, and not where a stall, a unit or a radius already narrows the search.
  v_by_word := v_n >= 2 and p_venue_id is null and v_unit is null and p_radius_meters is null;
  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), '')$n1$,
    $o2$    where v_n > 0 and n.release_id = v_release
$o2$,
    $n2$    where v_n > 0 and (v_n >= 2 or n.release_id = v_release)
$n2$,
    $o3$and (v_n < 1 or n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type)$o3$,
    $n3$and (v_n < 1
        or (n.release_id = any(v_rel1a) and n.name ilike any(v_pat1))
        or (n.release_id = any(v_rel1a) and n.food_type ilike any(v_pat1))
        or (n.release_id = any(v_rel1a) and v_tok1 <% n.name)
        or (n.release_id = any(v_rel1b) and v_tok1 <% n.food_type))$n3$,
    $o4$and (v_n < 2 or n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type)$o4$,
    $n4$and (v_n < 2
        or (n.release_id = any(v_rel2a) and n.name ilike any(v_pat2))
        or (n.release_id = any(v_rel2a) and n.food_type ilike any(v_pat2))
        or (n.release_id = any(v_rel2a) and v_tok2 <% n.name)
        or (n.release_id = any(v_rel2b) and v_tok2 <% n.food_type))$n4$,
    $o5$and (v_n < 3 or n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type)$o5$,
    $n5$and (v_n < 3
        or (n.release_id = any(v_rel3a) and n.name ilike any(v_pat3))
        or (n.release_id = any(v_rel3a) and n.food_type ilike any(v_pat3))
        or (n.release_id = any(v_rel3a) and v_tok3 <% n.name)
        or (n.release_id = any(v_rel3b) and v_tok3 <% n.food_type))$n5$,
    $o6$and (v_n < 4 or n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type)$o6$,
    $n6$and (v_n < 4
        or (n.release_id = any(v_rel4a) and n.name ilike any(v_pat4))
        or (n.release_id = any(v_rel4a) and n.food_type ilike any(v_pat4))
        or (n.release_id = any(v_rel4a) and v_tok4 <% n.name)
        or (n.release_id = any(v_rel4b) and v_tok4 <% n.food_type))$n6$,
    $o7$    where c.release_id = v_release
      and (p_venue_id is null$o7$,
    $n7$    where (v_by_word or c.release_id = v_release) -- by word: tested with each word below
      and (p_venue_id is null$n7$,
    $o8$(v_n < 1 or c.name ilike any(v_pat1) or c.food_type ilike any(v_pat1) or c.venue_name ilike any(v_pat1) or c.building_name ilike any(v_pat1)
          or v_tok1 <% c.name or v_tok1 <% c.food_type or v_tok1 <% c.venue_name or v_tok1 <% c.building_name)$o8$,
    $n8$(v_n < 1
          or (c.release_id = any(v_rel1a) and c.name ilike any(v_pat1))
          or (c.release_id = any(v_rel1a) and c.food_type ilike any(v_pat1))
          or (c.release_id = any(v_rel1a) and c.venue_name ilike any(v_pat1))
          or (c.release_id = any(v_rel1a) and c.building_name ilike any(v_pat1))
          or (c.release_id = any(v_rel1a) and v_tok1 <% c.name)
          or (c.release_id = any(v_rel1a) and v_tok1 <% c.food_type)
          or (c.release_id = any(v_rel1a) and v_tok1 <% c.venue_name)
          or (c.release_id = any(v_rel1b) and v_tok1 <% c.building_name))$n8$,
    $o9$(v_n < 2 or c.name ilike any(v_pat2) or c.food_type ilike any(v_pat2) or c.venue_name ilike any(v_pat2) or c.building_name ilike any(v_pat2)
          or v_tok2 <% c.name or v_tok2 <% c.food_type or v_tok2 <% c.venue_name or v_tok2 <% c.building_name)$o9$,
    $n9$(v_n < 2
          or (c.release_id = any(v_rel2a) and c.name ilike any(v_pat2))
          or (c.release_id = any(v_rel2a) and c.food_type ilike any(v_pat2))
          or (c.release_id = any(v_rel2a) and c.venue_name ilike any(v_pat2))
          or (c.release_id = any(v_rel2a) and c.building_name ilike any(v_pat2))
          or (c.release_id = any(v_rel2a) and v_tok2 <% c.name)
          or (c.release_id = any(v_rel2a) and v_tok2 <% c.food_type)
          or (c.release_id = any(v_rel2a) and v_tok2 <% c.venue_name)
          or (c.release_id = any(v_rel2b) and v_tok2 <% c.building_name))$n9$,
    $o10$(v_n < 3 or c.name ilike any(v_pat3) or c.food_type ilike any(v_pat3) or c.venue_name ilike any(v_pat3) or c.building_name ilike any(v_pat3)
          or v_tok3 <% c.name or v_tok3 <% c.food_type or v_tok3 <% c.venue_name or v_tok3 <% c.building_name)$o10$,
    $n10$(v_n < 3
          or (c.release_id = any(v_rel3a) and c.name ilike any(v_pat3))
          or (c.release_id = any(v_rel3a) and c.food_type ilike any(v_pat3))
          or (c.release_id = any(v_rel3a) and c.venue_name ilike any(v_pat3))
          or (c.release_id = any(v_rel3a) and c.building_name ilike any(v_pat3))
          or (c.release_id = any(v_rel3a) and v_tok3 <% c.name)
          or (c.release_id = any(v_rel3a) and v_tok3 <% c.food_type)
          or (c.release_id = any(v_rel3a) and v_tok3 <% c.venue_name)
          or (c.release_id = any(v_rel3b) and v_tok3 <% c.building_name))$n10$,
    $o11$(v_n < 4 or c.name ilike any(v_pat4) or c.food_type ilike any(v_pat4) or c.venue_name ilike any(v_pat4) or c.building_name ilike any(v_pat4)
          or v_tok4 <% c.name or v_tok4 <% c.food_type or v_tok4 <% c.venue_name or v_tok4 <% c.building_name)$o11$,
    $n11$(v_n < 4
          or (c.release_id = any(v_rel4a) and c.name ilike any(v_pat4))
          or (c.release_id = any(v_rel4a) and c.food_type ilike any(v_pat4))
          or (c.release_id = any(v_rel4a) and c.venue_name ilike any(v_pat4))
          or (c.release_id = any(v_rel4a) and c.building_name ilike any(v_pat4))
          or (c.release_id = any(v_rel4a) and v_tok4 <% c.name)
          or (c.release_id = any(v_rel4a) and v_tok4 <% c.food_type)
          or (c.release_id = any(v_rel4a) and v_tok4 <% c.venue_name)
          or (c.release_id = any(v_rel4b) and v_tok4 <% c.building_name))$n11$
  ];
begin
  if strpos(v_def, 'v_by_word') > 0 then
    raise notice 'dish search already looks up every word; nothing to do';
    return;
  end if;
  for i in 1..cardinality(v_edits) by 2 loop
    if (length(v_def) - length(replace(v_def, v_edits[i], ''))) / length(v_edits[i]) <> 1 then
      raise exception 'dish search does not contain edit % exactly once (round 15 must be live and unchanged); nothing was changed', (i + 1) / 2;
    end if;
    v_def := replace(v_def, v_edits[i], v_edits[i + 1]);
  end loop;
  execute v_def;
end
$patch$;
notify pgrst, 'reload schema';
