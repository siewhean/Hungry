-- smoke: supabase/smoke/catalog_search_and_suggest_speed.sql
-- Phase 2 (/goal speed pass): Sub-200ms catalog search, typeahead, Home browse rails, and
--   inline taste vectors (eliminating the serial get_dish_taste_vectors_batch 2nd RTT).
--   Zero giant indexes added to 4 GB public.catalog_raw_dish_cards.
--   1. Create compact app_private.catalog_suggest_entries (~36k rows, ~3 MB) with prefix btree
--      + trigram GIN indexes, maintained by trigger on public.catalog_releases activation.
--   2. Add compact FTS GIN indexes (~27 MB total) on catalog_dish_search_names and
--      catalog_raw_venue_cards + app_private.catalog_fts_query helper.
--   3. Optimize catalog_raw_dishes_page: venue-first GiST KNN for Home nearby browse,
--      FTS-first + spatial-venue-first narrowing for text search (trigram fallback on typos),
--      SG-wide brand-dedupe cap, and inline taste_vector/taste_confidence/taste_source on visible.
--   4. Optimize catalog_raw_venues_page: FTS-first + spatial narrowing + GiST KNN nearby browse.
--   5. Optimize catalog_first_letter_search: tighter pool + inline 6-axis taste arithmetic.
-- Rollback: supabase/rollbacks/20261226050000_catalog_search_and_suggest_speed.down.sql

-- 1. Compact suggest index table
create table if not exists app_private.catalog_suggest_entries (
  release_id uuid not null,
  kind text not null,
  kind_rank smallint not null,
  label text not null,
  label_lower text not null,
  weight integer not null,
  ref_id text,
  subtitle text
);

create index if not exists idx_catalog_suggest_entries_rel_prefix
  on app_private.catalog_suggest_entries (release_id, label_lower text_pattern_ops);

create index if not exists idx_catalog_suggest_entries_rel_kind
  on app_private.catalog_suggest_entries (release_id, kind);

create index if not exists idx_catalog_suggest_entries_rel_trgm
  on app_private.catalog_suggest_entries using gin (release_id, label_lower gin_trgm_ops)
  with (fastupdate = off);

create or replace function app_private.populate_catalog_suggest_entries(p_release_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  if p_release_id is null then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('populate_catalog_suggest_entries', 0));

  delete from app_private.catalog_suggest_entries e
  where e.release_id = p_release_id
     or not exists (select 1 from public.catalog_releases r where r.id = e.release_id);

  insert into app_private.catalog_suggest_entries (
    release_id, kind, kind_rank, label, label_lower, weight, ref_id, subtitle
  )
  select
    p_release_id, 'food_type', 0::smallint, c.food_type, lower(c.food_type),
    count(*)::integer, null::text, null::text
  from public.catalog_raw_dish_cards c
  where c.release_id = p_release_id
    and c.food_type is not null
  group by c.food_type
  union all
  select
    p_release_id, 'place', 1::smallint, max(c.building_name), lower(max(c.building_name)),
    count(*)::integer, c.building_id, null::text
  from public.catalog_raw_venue_cards c
  where c.release_id = p_release_id
    and c.building_name is not null
  group by c.building_id
  having count(*) >= 3
  union all
  select
    p_release_id, 'stall', 2::smallint, c.name, lower(c.name),
    count(*)::integer,
    case when count(*) = 1 then min(c.id) end,
    case when count(*) = 1 then max(c.building_name) end
  from public.catalog_raw_venue_cards c
  where c.release_id = p_release_id
  group by c.name;
end;
$$;

revoke all on function app_private.populate_catalog_suggest_entries(uuid) from public;

create or replace function app_private.trg_catalog_suggest_on_activate()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
begin
  perform app_private.populate_catalog_suggest_entries(new.id);
  return null;
end;
$$;

drop trigger if exists trg_catalog_suggest_on_activate on public.catalog_releases;
create trigger trg_catalog_suggest_on_activate
  after insert or update of status on public.catalog_releases
  for each row
  when (new.status = 'active'::text)
  execute function app_private.trg_catalog_suggest_on_activate();

-- Populate for active release immediately
select app_private.populate_catalog_suggest_entries(
  (select id from public.catalog_releases where status = 'active' limit 1)
);
analyze app_private.catalog_suggest_entries;

create or replace function public.catalog_suggest(
  p_prefix text default null::text,
  p_limit integer default 8
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_release uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 8), 1), 8);
  v_prefix text := left(nullif(trim(coalesce(p_prefix, '')), ''), 64);
  v_prefix_lower text;
  v_escaped text;
  v_items jsonb;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(null);

  if v_prefix is null or char_length(v_prefix) < 2 then
    select (
      select coalesce(jsonb_agg(e.value order by e.ord), '[]'::jsonb)
      from jsonb_array_elements(h.popular_food_types) with ordinality e(value, ord)
      where e.ord <= v_limit
    )
    into v_items
    from public.catalog_release_highlights h
    where h.release_id = v_release;
    if v_items is not null then
      return v_items;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'food_type', 'label', t.label) order by t.weight desc, t.label), '[]'::jsonb)
    into v_items
    from (
      select e.label, e.weight
      from app_private.catalog_suggest_entries e
      where e.release_id = v_release and e.kind = 'food_type'
      order by e.weight desc, e.label
      limit v_limit
    ) t;
    return v_items;
  end if;

  if not exists (select 1 from app_private.catalog_suggest_entries e where e.release_id = v_release limit 1) then
    perform app_private.populate_catalog_suggest_entries(v_release);
  end if;

  v_prefix_lower := lower(v_prefix);
  v_escaped := replace(replace(replace(v_prefix_lower, '\', '\\'), '%', '\%'), '_', '\_');

  with matches as (
    select
      e.kind,
      e.label,
      e.kind_rank,
      e.weight,
      e.ref_id as ref,
      e.subtitle as sub,
      (e.label_lower like v_escaped || '%') as starts_with
    from app_private.catalog_suggest_entries e
    where e.release_id = v_release
      and (
        e.label_lower like v_escaped || '%'
        or e.label_lower like '% ' || v_escaped || '%'
      )
  ),
  ranked as (
    select kind, label, kind_rank, weight, ref, sub, starts_with
    from matches
    order by starts_with desc, kind_rank, weight desc, label
    limit v_limit
  )
  select coalesce(jsonb_agg(
    jsonb_build_object('kind', kind, 'label', label)
      || case when ref is null then '{}'::jsonb else jsonb_build_object('id', ref) end
      || case when sub is null then '{}'::jsonb else jsonb_build_object('subtitle', sub) end
    order by starts_with desc, kind_rank, weight desc, label
  ), '[]'::jsonb)
  into v_items
  from ranked;

  if jsonb_array_length(v_items) = 0 then
    with swaps as (
      select substr(v_prefix_lower, 1, i - 1) || substr(v_prefix_lower, i + 1, 1)
             || substr(v_prefix_lower, i, 1) || substr(v_prefix_lower, i + 2) as swapped
      from generate_series(1, char_length(v_prefix_lower) - 1) as i
    ),
    cand as (
      select e.label, e.weight
      from app_private.catalog_suggest_entries e
      where e.release_id = v_release and e.kind = 'food_type'
      union all
      select initcap(a.canonical), 0
      from public.catalog_food_aliases a
    ),
    scored as (
      select
        cand.label,
        max(cand.weight) as weight,
        max(case when lower(cand.label) in (select swapped from swaps) then 1.0 else similarity(cand.label, v_prefix) end) as score
      from cand
      group by cand.label
    ),
    best as (
      select s.label, s.weight, s.score
      from scored s
      where s.score >= 0.2
      order by s.score desc, s.weight desc, s.label
      limit v_limit
    )
    select coalesce(jsonb_agg(jsonb_build_object('kind', 'food_type', 'label', b.label) order by b.score desc, b.weight desc, b.label), '[]'::jsonb)
    into v_items
    from best b;
  end if;

  return v_items;
end;
$$;

revoke all on function public.catalog_suggest(text, integer) from public;
grant execute on function public.catalog_suggest(text, integer) to anon, authenticated, service_role;

-- 2. Compact FTS GIN indexes (~27 MB total) + prefix tsquery builder
create index if not exists idx_catalog_dish_search_names_rel_tsv
  on public.catalog_dish_search_names
  using gin (release_id, to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(food_type, '')))
  with (fastupdate = off);

create index if not exists idx_catalog_raw_venue_cards_rel_tsv
  on public.catalog_raw_venue_cards
  using gin (release_id, to_tsvector('simple', coalesce(name, '') || ' ' || coalesce(building_name, '')))
  with (fastupdate = off);

create or replace function app_private.catalog_fts_query(
  p_slots integer[],
  p_variants text[],
  p_n integer
)
returns tsquery
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  v_slot integer;
  v_slot_exprs text[] := '{}'::text[];
  v_var_exprs text[];
  v_var text;
  v_tokens text[];
  v_tok_expr text;
  v_i integer;
  v_n integer := coalesce(p_n, 0);
begin
  if v_n = 0 or p_slots is null or p_variants is null then
    return null;
  end if;

  for v_slot in 1..v_n loop
    v_var_exprs := '{}'::text[];
    for v_i in 1..coalesce(cardinality(p_variants), 0) loop
      if p_slots[v_i] <> v_slot then
        continue;
      end if;
      v_var := btrim(regexp_replace(lower(coalesce(p_variants[v_i], '')), '[^a-z0-9]+', ' ', 'g'));
      if v_var = '' then
        continue;
      end if;
      v_tokens := string_to_array(regexp_replace(v_var, '\s+', ' ', 'g'), ' ');
      select string_agg(tok || ':*', ' & ')
      into v_tok_expr
      from unnest(v_tokens) as tok
      where char_length(tok) >= 1;
      if v_tok_expr is not null and not (v_tok_expr = any(v_var_exprs)) then
        v_var_exprs := array_append(v_var_exprs, '(' || v_tok_expr || ')');
      end if;
    end loop;

    -- Non-ASCII / punctuation-only slot: signal caller to fall back to trigram
    if cardinality(v_var_exprs) = 0 then
      return null;
    end if;
    v_slot_exprs := array_append(v_slot_exprs, '(' || array_to_string(v_var_exprs, ' | ') || ')');
  end loop;

  if cardinality(v_slot_exprs) = 0 then
    return null;
  end if;

  begin
    return to_tsquery('simple', array_to_string(v_slot_exprs, ' & '));
  exception when others then
    return null;
  end;
end;
$$;

-- 3. Fast catalog_raw_dishes_page (venue-first KNN + FTS-first search + inline taste_vector)
create or replace function public.catalog_raw_dishes_page(
  p_query text default null::text,
  p_lat double precision default null::double precision,
  p_lng double precision default null::double precision,
  p_radius_meters integer default null::integer,
  p_cuisine_tags text[] default '{}'::text[],
  p_dietary_flags text[] default '{}'::text[],
  p_max_price numeric default null::numeric,
  p_open_only boolean default false,
  p_sort text default 'quality'::text,
  p_cursor text default null::text,
  p_release_id uuid default null::uuid,
  p_limit integer default 24,
  p_venue_id text default null::text,
  p_building_types text[] default '{}'::text[],
  p_food_keywords text[] default '{}'::text[],
  p_building_id text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set plan_cache_mode = 'force_custom_plan'
set jit = 'off'
as $$
declare
  v_release uuid; v_cursor jsonb; v_fingerprint text; v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 50);
  v_items jsonb; v_next text; v_count integer; v_match_count integer;
  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;
  v_like text;
  v_point geography;
  v_halal_filter boolean := 'halal' = any(coalesce(p_dietary_flags, '{}'));
  v_dietary_non_halal text[] := array_remove(coalesce(p_dietary_flags, '{}'), 'halal');
  v_halal_unknown integer;
  v_food_patterns text[];
  v_totals jsonb;
  v_slots integer[]; v_variants text[]; v_weights double precision[]; v_n integer := 0;
  v_tok1 text; v_tok2 text; v_tok3 text; v_tok4 text;
  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
  v_tsq tsquery := null;
  v_try_fts boolean := false;
  v_venue_k integer := 80;
  v_venue_got integer := 0;
  v_use_venue_knn boolean := false;
  v_scoped_venue_ids text[] := null;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_totals := (select jsonb_build_object('venues', venue_total, 'dishes', dish_total) from public.catalog_releases where id = v_release);

  if v_query is not null and char_length(v_query) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
  end if;

  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  v_like := '%' || replace(replace(replace(coalesce(v_query, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  if v_query is not null then
    select coalesce(array_agg(t.slot order by t.slot, t.variant), '{}'), coalesce(array_agg(t.variant order by t.slot, t.variant), '{}'),
      coalesce(array_agg(t.weight order by t.slot, t.variant), '{}'), coalesce(max(t.slot), 0),
      max(t.variant) filter (where t.slot = 1 and t.is_token), max(t.variant) filter (where t.slot = 2 and t.is_token),
      max(t.variant) filter (where t.slot = 3 and t.is_token), max(t.variant) filter (where t.slot = 4 and t.is_token),
      array_agg(t.pattern) filter (where t.slot = 1), array_agg(t.pattern) filter (where t.slot = 2),
      array_agg(t.pattern) filter (where t.slot = 3), array_agg(t.pattern) filter (where t.slot = 4)
    into v_slots, v_variants, v_weights, v_n, v_tok1, v_tok2, v_tok3, v_tok4, v_pat1, v_pat2, v_pat3, v_pat4
    from app_private.catalog_search_terms(v_query) t;
    if v_n = 0 then
      return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
    end if;
    v_tsq := app_private.catalog_fts_query(v_slots, v_variants, v_n);
    v_try_fts := v_tsq is not null;
  end if;

  v_food_patterns := coalesce((
    select array_agg('%' || replace(replace(replace(k.keyword, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    from (
      select left(trim(raw.keyword), 40) as keyword
      from unnest(coalesce(p_food_keywords, '{}')) as raw(keyword)
      where nullif(trim(raw.keyword), '') is not null
      limit 12
    ) k
  ), '{}');

  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), ''), coalesce(p_lat::text, ''), coalesce(p_lng::text, ''), coalesce(p_radius_meters::text, ''), array_to_string(coalesce(p_cuisine_tags, '{}'), ','), array_to_string(coalesce(p_dietary_flags, '{}'), ','), array_to_string(coalesce(p_building_types, '{}'), ','), array_to_string(v_food_patterns, ','), coalesce(p_max_price::text, ''), p_open_only::text, p_sort, coalesce(p_venue_id, ''), coalesce(p_building_id, '')));
  v_cursor := case when p_cursor is null then null else public.catalog_raw_cursor_value(p_cursor) end;
  if v_cursor is not null and (v_cursor->>'release_id')::uuid <> v_release then raise exception 'catalog cursor release mismatch' using errcode = '22023'; end if;
  if v_cursor is not null and v_cursor->>'fingerprint' <> v_fingerprint then raise exception 'catalog cursor query mismatch' using errcode = '22023'; end if;

  -- Search home "Dishes to Discover" fast path (unchanged)
  if v_cursor is null and v_n = 0 and v_query is null and p_sort not in ('nearby', 'relevance', 'price')
     and p_lat is null and p_lng is null and p_radius_meters is null
     and cardinality(coalesce(p_cuisine_tags, '{}')) = 0 and cardinality(coalesce(p_dietary_flags, '{}')) = 0
     and cardinality(coalesce(p_building_types, '{}')) = 0 and cardinality(v_food_patterns) = 0
     and p_max_price is null and not coalesce(p_open_only, false) and p_venue_id is null and p_building_id is null
     and v_unit is null and v_limit = 3 and p_sort = 'quality' then
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(
        (to_jsonb(f) - 'listing_location' - 'quality_score')
          || jsonb_build_object('distance_meters', null)
          || case when dtv.dish_id is not null then jsonb_build_object(
               'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
               'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
               'taste_source', coalesce(dtv.source, 'default')
             ) else '{}'::jsonb end
        order by coalesce(f.quality_score, -1) desc, f.review_count desc, f.id), '[]'::jsonb),
      'next_cursor', null, 'release_id', v_release,
      'match_count', least(coalesce((v_totals->>'dishes')::integer, 0), 100), 'totals', v_totals)
    into v_items
    from (
      select c.*
      from public.catalog_release_highlights h
      join public.catalog_raw_dish_cards c
        on c.release_id = v_release and c.id in (select jsonb_array_elements_text(h.featured_dishes))
      where h.release_id = v_release
      order by coalesce(c.quality_score, -1) desc, c.review_count desc, c.id
      limit v_limit
    ) f
    left join public.dish_taste_vectors dtv on dtv.dish_id = f.id;
    if jsonb_array_length(v_items->'items') > 0 then return v_items; end if;
  end if;

  -- Path 1: Venue-first GiST KNN for Home nearby browse (replaces OFFSET 1499 on 4 GB table)
  v_use_venue_knn := (
    v_n = 0 and v_query is null and p_sort = 'nearby' and v_point is not null
    and p_venue_id is null and p_building_id is null and v_unit is null and not v_halal_filter
  );

  if v_use_venue_knn then
    <<venue_knn_loop>>
    loop
      with near_venues as materialized (
        select v.id as venue_id
        from public.catalog_raw_venue_cards v
        where v.release_id = v_release
          and (p_radius_meters is null or st_dwithin(v.listing_location, v_point, p_radius_meters))
          and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
          and (not p_open_only or v.is_open)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
          and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
          and v.menu_count > 0
          and (
            v_cursor is null
            or st_distance(v.listing_location, v_point)::integer >= coalesce((v_cursor->>'distance')::integer, -1)
          )
        order by v.listing_location <-> v_point
        limit v_venue_k
      ),
      candidates as materialized (
        select c.*,
          coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
          coalesce(c.price, 1000000)::double precision as price_key
        from near_venues nv
        join public.catalog_raw_dish_cards c on c.release_id = v_release and c.venue_id = nv.venue_id
        where (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
          and (not p_open_only or c.is_open)
          and (p_max_price is null or c.price <= p_max_price)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
          and c.dietary_flags @> v_dietary_non_halal
          and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
               or cardinality(v_food_patterns) > 0
               or c.food_category is distinct from 'Drinks')
          and (cardinality(v_food_patterns) = 0 or c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns))
          and (p_radius_meters is null or st_dwithin(c.listing_location, v_point, p_radius_meters))
      ),
      dish_keys as materialized (
        select c.id,
          coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) as k_stall,
          coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
        from candidates c
      ),
      kept_ids as materialized (
        select distinct on (k.k_stall, k.k_dish) c.id
        from candidates c
        join dish_keys k on k.id = c.id
        order by k.k_stall, k.k_dish, c.computed_distance, c.id
      ),
      one_per_brand as materialized (
        select c.* from candidates c where c.id in (select id from kept_ids)
      ),
      page as materialized (
        select * from one_per_brand c
        where v_cursor is null
          or c.computed_distance > coalesce((v_cursor->>'distance')::integer, -1)
          or (c.computed_distance = (v_cursor->>'distance')::integer and c.id > v_cursor->>'id')
        order by c.computed_distance asc, c.id asc
        limit v_limit + 1
      ),
      visible as (select * from page limit v_limit),
      tail as (select * from page offset v_limit limit 1),
      cursor_row as (
        select * from visible where exists (select 1 from tail)
        order by computed_distance desc, id desc limit 1
      )
      select
        (select count(*)::integer from near_venues),
        coalesce((
          select jsonb_agg(
            (to_jsonb(vis) - 'listing_location' - 'computed_distance' - 'price_key' - 'quality_score')
              || jsonb_build_object('distance_meters', nullif(vis.computed_distance, 2147483647))
              || case when dtv.dish_id is not null then jsonb_build_object(
                   'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
                   'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
                   'taste_source', coalesce(dtv.source, 'default')
                 ) else '{}'::jsonb end
            order by vis.computed_distance asc, vis.id asc
          )
          from visible vis
          left join public.dish_taste_vectors dtv on dtv.dish_id = vis.id
        ), '[]'::jsonb),
        (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'distance', computed_distance, 'review_count', review_count, 'score', computed_distance)) from cursor_row),
        (select count(*)::integer from (select 1 from one_per_brand limit 100) capped)
      into v_venue_got, v_items, v_next, v_match_count;

      exit venue_knn_loop when coalesce(v_match_count, 0) >= 100 or v_venue_got < v_venue_k or v_venue_k >= 1200;
      v_venue_k := case when v_venue_k = 80 then 280 else 1200 end;
    end loop venue_knn_loop;

    return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals, 'halal_unconfirmed_count', null);
  end if;

  -- Path 2: FTS-first text search (with spatial venue-first narrowing + trigram fallback for typos)
  <<search_mode>>
  loop
    v_scoped_venue_ids := null;
    if p_venue_id is null and p_building_id is null and v_unit is null then
      if v_n > 0 and v_try_fts then
        select coalesce(array_agg(sv.venue_id), '{}'::text[])
        into v_scoped_venue_ids
        from (
          select distinct u.venue_id
          from public.catalog_dish_search_names n
          cross join lateral unnest(n.venue_ids) as u(venue_id)
          where n.release_id = v_release
            and to_tsvector('simple', coalesce(n.name, '') || ' ' || coalesce(n.food_type, '')) @@ v_tsq
          union
          select v.id as venue_id
          from public.catalog_raw_venue_cards v
          where v.release_id = v_release
            and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq
        ) sv
        where (
          (v_point is null or p_radius_meters is null)
          or sv.venue_id in (
            select v.id
            from public.catalog_raw_venue_cards v
            where v.release_id = v_release
              and st_dwithin(v.listing_location, v_point, p_radius_meters)
              and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
              and (not p_open_only or v.is_open)
              and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
              and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
              and v.menu_count > 0
          )
        );
        if cardinality(v_scoped_venue_ids) = 0 then
          v_items := '[]'::jsonb;
          v_count := 0;
          v_next := null;
          v_match_count := 0;
          v_halal_unknown := 0;
          exit search_mode when v_cursor is not null;
          v_try_fts := false;
          continue search_mode;
        end if;
      elsif v_n = 0 and v_point is not null and p_radius_meters is not null then
        select coalesce(array_agg(v.id), '{}'::text[])
        into v_scoped_venue_ids
        from public.catalog_raw_venue_cards v
        where v.release_id = v_release
          and st_dwithin(v.listing_location, v_point, p_radius_meters)
          and (cardinality(coalesce(p_building_types, '{}')) = 0 or v.building_type = any(p_building_types))
          and (not p_open_only or v.is_open)
          and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or v.cuisine_tags && p_cuisine_tags)
          and (cardinality(v_dietary_non_halal) = 0 or v.dietary_flags @> v_dietary_non_halal)
          and v.menu_count > 0;
        if cardinality(v_scoped_venue_ids) = 0 then
          v_items := '[]'::jsonb;
          v_count := 0;
          v_next := null;
          v_match_count := 0;
          v_halal_unknown := 0;
          exit search_mode;
        end if;
      end if;
    end if;

    with fts_name_pairs as materialized (
      select n.name, n.food_type, n.venue_ids, s.scores,
        s.scores[1] > 0 and (select 0.4 * max(w) < 0.6 * min(w) from unnest(v_weights) as w) as final_score
      from public.catalog_dish_search_names n
      cross join lateral (
        select app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, n.name, n.food_type, null, null) as scores
        offset 0
      ) s
      where v_n > 0 and n.release_id = v_release
        and (
          (v_try_fts and to_tsvector('simple', coalesce(n.name, '') || ' ' || coalesce(n.food_type, '')) @@ v_tsq)
          or (not v_try_fts
            and (v_n < 1 or n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type)
            and (v_n < 2 or n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type)
            and (v_n < 3 or n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type)
            and (v_n < 4 or n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type))
        )
    ),
    name_hit_venues as materialized (
      select distinct u.venue_id
      from fts_name_pairs p
      cross join lateral unnest(p.venue_ids) as u(venue_id)
      where p.scores[1] > 0
    ),
    venue_text_hits as materialized (
      select v.id as venue_id
      from public.catalog_raw_venue_cards v
      where v_n > 0 and v_try_fts
        and v.release_id = v_release
        and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq
    ),
    nearby_allowed_venues as (
      select v.id as venue_id
      from public.catalog_raw_venue_cards v
      where v_point is not null and p_radius_meters is not null
        and v.release_id = v_release
        and st_dwithin(v.listing_location, v_point, p_radius_meters)
        and (v_n = 0 or not v_try_fts
          or v.id in (select venue_id from name_hit_venues)
          or v.id in (select venue_id from venue_text_hits))
    ),
    raw_candidates as materialized (
      select c.*,
        case d.dietary_status->'flags'->>'halal'
          when 'yes' then true
          when 'no' then false
          else c.dietary_flags @> array['halal']::text[]
        end is true as search_halal_confirmed,
        (c.dietary_flags @> array['halal']::text[] or d.dietary_status->'flags'->>'halal' in ('yes', 'no')) is not true as search_halal_unknown,
        coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
        coalesce(c.price, 1000000)::double precision as price_key,
        round((case when v_query is null then 0::double precision
          else m.scores[2]
            + case when lower(c.name) = lower(v_query) then 0.1 when c.name ilike v_like then 0.05 else 0 end
            + coalesce(0.15 * exp(-st_distance(c.listing_location, v_point) / 3000.0), 0)
            + 0.04 * least(ln(1 + greatest(c.review_count, 0)::double precision) / ln(51::double precision), 1)
            + 0.03 * least(greatest(c.rating, 0)::double precision, 5) / 5
            + case when c.verification_status in ('verified', 'approved') then 0.02 else 0 end
            + case when c.image_url is not null then 0.01 else 0 end end)::numeric, 6)::double precision as relevance
      from (
        select c0.*
        from unnest(v_scoped_venue_ids) as sv(venue_id)
        join public.catalog_raw_dish_cards c0
          on c0.release_id = v_release and c0.venue_id = sv.venue_id
        where v_scoped_venue_ids is not null
        union all
        select c0.*
        from public.catalog_raw_dish_cards c0
        where v_scoped_venue_ids is null and c0.release_id = v_release
      ) c
      left join name_hit_venues nh on nh.venue_id = c.venue_id
      left join fts_name_pairs hs on hs.final_score and hs.name = c.name and hs.food_type is not distinct from c.food_type
      left join public.dishes d on v_halal_filter and d.id = c.id
      cross join lateral (
        select case when v_n = 0 then array[0, 0]::double precision[]
          when hs.name is not null then hs.scores
          else app_private.catalog_text_match(v_slots, v_variants, v_weights, v_n, c.name, c.food_type, c.venue_name, c.building_name) end as scores
        offset 0
      ) m
      where (p_venue_id is null or c.venue_id = p_venue_id)
        and (p_building_id is null or c.building_id = p_building_id)
        and (
          v_point is null or p_radius_meters is null or p_venue_id is not null or p_building_id is not null
          or v_scoped_venue_ids is not null
          or c.venue_id in (select venue_id from nearby_allowed_venues)
        )
        and (v_unit is null or c.venue_id in (
          select unit_stall.id from public.catalog_raw_venue_cards unit_stall
          where unit_stall.release_id = v_release
            and app_private.catalog_search_unit(unit_stall.unit_number) = v_unit
        ))
        and (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
        and (p_open_only = false or c.is_open)
        and (p_max_price is null or c.price <= p_max_price)
        and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
        and c.dietary_flags @> v_dietary_non_halal
        and (not (coalesce(p_dietary_flags, '{}') && array['vegetarian', 'vegan']::text[])
             or v_query is not null or cardinality(v_food_patterns) > 0
             or c.food_category is distinct from 'Drinks')
        and (cardinality(v_food_patterns) = 0 or c.food_type ilike any(v_food_patterns) or c.food_category ilike any(v_food_patterns) or c.name ilike any(v_food_patterns))
        and (v_n = 0 or (
          (
            v_try_fts and (
              hs.name is not null
              or (nh.venue_id is not null and exists (
                select 1 from fts_name_pairs fp
                where fp.scores[1] > 0 and fp.name = c.name and fp.food_type is not distinct from c.food_type
              ))
              or (nh.venue_id is null and c.venue_id in (select venue_id from venue_text_hits))
            )
          )
          or (
            not v_try_fts
            and (v_n < 1 or c.name ilike any(v_pat1) or c.food_type ilike any(v_pat1) or c.venue_name ilike any(v_pat1) or c.building_name ilike any(v_pat1)
              or v_tok1 <% c.name or v_tok1 <% c.food_type or v_tok1 <% c.venue_name or v_tok1 <% c.building_name)
            and (v_n < 2 or c.name ilike any(v_pat2) or c.food_type ilike any(v_pat2) or c.venue_name ilike any(v_pat2) or c.building_name ilike any(v_pat2)
              or v_tok2 <% c.name or v_tok2 <% c.food_type or v_tok2 <% c.venue_name or v_tok2 <% c.building_name)
            and (v_n < 3 or c.name ilike any(v_pat3) or c.food_type ilike any(v_pat3) or c.venue_name ilike any(v_pat3) or c.building_name ilike any(v_pat3)
              or v_tok3 <% c.name or v_tok3 <% c.food_type or v_tok3 <% c.venue_name or v_tok3 <% c.building_name)
            and (v_n < 4 or c.name ilike any(v_pat4) or c.food_type ilike any(v_pat4) or c.venue_name ilike any(v_pat4) or c.building_name ilike any(v_pat4)
              or v_tok4 <% c.name or v_tok4 <% c.food_type or v_tok4 <% c.venue_name or v_tok4 <% c.building_name)
          )
        ))
        and (v_n = 0 or m.scores[1] > 0 or (m.scores[2] > 0 and nh.venue_id is null))
    ),
    candidates as materialized (
      select * from raw_candidates c
      order by
        case when v_halal_filter then (not c.search_halal_confirmed) end asc,
        case when p_sort = 'nearby' then c.computed_distance end asc,
        case when p_sort = 'relevance' then c.relevance end desc,
        case when p_sort = 'price' then c.price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then c.review_count end desc,
        c.id asc
      limit case when p_radius_meters is null and v_n > 0 then 800 end
    ),
    dish_keys as materialized (
      select c.id,
        case when p_venue_id is not null then c.id
          else coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) end as k_stall,
        coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
      from candidates c
    ),
    stall_names as materialized (
      select distinct k.k_dish, k.k_stall from dish_keys k
    ),
    brand_of as materialized (
      select distinct on (s.k_dish, s.k_stall) s.k_dish, s.k_stall, coalesce(p.k_stall, s.k_stall) as k_brand
      from stall_names s
      left join lateral (
        select array_to_string(x.w[1:i], ' ') as pre, i
        from (select string_to_array(s.k_stall, ' ') as w) x, generate_series(1, cardinality(x.w) - 1) as i
      ) pr on true
      left join stall_names p on p.k_dish = s.k_dish and p.k_stall = pr.pre and length(pr.pre) >= 6
      order by s.k_dish, s.k_stall, (p.k_stall is null), pr.i
    ),
    kept_ids as materialized (
      select distinct on (b.k_brand, k.k_dish) c.id
      from candidates c
      join dish_keys k on k.id = c.id
      join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
      order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
    ),
    one_per_brand as materialized (
      select c.* from candidates c where c.id in (select id from kept_ids)
    ),
    page as materialized (
      select * from one_per_brand c
      where (not v_halal_filter or c.search_halal_confirmed) and (v_cursor is null
        or (p_sort = 'nearby' and (c.computed_distance > coalesce((v_cursor->>'distance')::integer, -1) or (c.computed_distance = (v_cursor->>'distance')::integer and c.id > v_cursor->>'id')))
        or (p_sort = 'relevance' and (c.relevance < (v_cursor->>'score')::double precision or (c.relevance = (v_cursor->>'score')::double precision and c.id > v_cursor->>'id')))
        or (p_sort = 'price' and (c.price_key > (v_cursor->>'score')::double precision or (c.price_key = (v_cursor->>'score')::double precision and c.id > v_cursor->>'id')))
        or (p_sort not in ('nearby', 'relevance', 'price') and (
          coalesce(c.quality_score, -1) < (v_cursor->>'score')::double precision
          or (coalesce(c.quality_score, -1) = (v_cursor->>'score')::double precision and (
            c.review_count < coalesce((v_cursor->>'review_count')::integer, 0)
            or (c.review_count = coalesce((v_cursor->>'review_count')::integer, 0) and c.id > v_cursor->>'id')
          ))
        )))
      order by
        case when p_sort = 'nearby' then c.computed_distance end asc,
        case when p_sort = 'relevance' then c.relevance end desc,
        case when p_sort = 'price' then c.price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then c.review_count end desc,
        c.id asc
      limit v_limit + 1
    ),
    visible as (select * from page limit v_limit),
    tail as (select * from page offset v_limit limit 1),
    cursor_row as (
      select * from visible where exists (select 1 from tail)
      order by
        case when p_sort = 'nearby' then computed_distance end desc,
        case when p_sort = 'relevance' then relevance end asc,
        case when p_sort = 'price' then price_key end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then review_count end asc,
        id desc
      limit 1
    )
    select
      coalesce(jsonb_agg(
        (to_jsonb(vis) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score' - 'search_halal_confirmed' - 'search_halal_unknown')
          || jsonb_build_object('distance_meters', nullif(vis.computed_distance, 2147483647))
          || case when dtv.dish_id is not null then jsonb_build_object(
               'taste_vector', jsonb_build_object('sweet', dtv.sweet, 'spicy', dtv.spicy, 'sour', dtv.sour, 'salty', dtv.salty, 'rich', dtv.rich, 'aromatic', dtv.aromatic),
               'taste_confidence', case when coalesce(dtv.source, 'default') = 'default' then 0 else coalesce(dtv.confidence, 0) end,
               'taste_source', coalesce(dtv.source, 'default')
             ) else '{}'::jsonb end
        order by
          case when p_sort = 'nearby' then vis.computed_distance end asc,
          case when p_sort = 'relevance' then vis.relevance end desc,
          case when p_sort = 'price' then vis.price_key end asc,
          case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(vis.quality_score, -1) end desc,
          case when p_sort not in ('nearby', 'relevance', 'price') then vis.review_count end desc,
          vis.id asc
      ), '[]'::jsonb),
      count(*)::integer,
      (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'distance', computed_distance, 'review_count', review_count, 'score', case when p_sort = 'nearby' then computed_distance else case when p_sort = 'relevance' then relevance else case when p_sort = 'price' then price_key else coalesce(quality_score, -1) end end end)) from cursor_row),
      (select count(*)::integer from (select 1 from one_per_brand where not v_halal_filter or search_halal_confirmed limit 100) capped),
      (select count(*)::integer from one_per_brand where v_halal_filter and search_halal_unknown)
    into v_items, v_count, v_next, v_match_count, v_halal_unknown
    from visible vis
    left join public.dish_taste_vectors dtv on dtv.dish_id = vis.id;

    -- Fall back from FTS to trigram only if FTS yielded fewer than v_limit hits (typos like "laska")
    exit search_mode when not v_try_fts or v_n = 0 or coalesce(v_count, 0) >= v_limit or v_cursor is not null;
    v_try_fts := false;
  end loop search_mode;

  return jsonb_build_object(
    'items', v_items, 'next_cursor', v_next, 'release_id', v_release,
    'match_count', v_match_count, 'totals', v_totals,
    'halal_unconfirmed_count', case when v_halal_filter then v_halal_unknown end
  );
end;
$$;

revoke all on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) from public;
grant execute on function public.catalog_raw_dishes_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text, text[], text[], text
) to anon, authenticated, service_role;

-- 4. Fast catalog_raw_venues_page (FTS-first + spatial narrowing + GiST KNN nearby)
create or replace function public.catalog_raw_venues_page(
  p_query text default null::text,
  p_lat double precision default null::double precision,
  p_lng double precision default null::double precision,
  p_radius_meters integer default null::integer,
  p_cuisine_tags text[] default '{}'::text[],
  p_dietary_flags text[] default '{}'::text[],
  p_max_price numeric default null::numeric,
  p_open_only boolean default false,
  p_sort text default 'quality'::text,
  p_cursor text default null::text,
  p_release_id uuid default null::uuid,
  p_limit integer default 24,
  p_building_types text[] default '{}'::text[],
  p_food_keywords text[] default '{}'::text[],
  p_building_id text default null::text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set plan_cache_mode = 'force_custom_plan'
set jit = 'off'
as $$
declare
  v_release uuid; v_limit integer := least(greatest(coalesce(p_limit, 24), 1), 50); v_items jsonb; v_next text; v_fingerprint text; v_cursor jsonb;
  v_match_count integer; v_count integer;
  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;
  v_like text;
  v_point geography;
  v_food_patterns text[];
  v_totals jsonb;
  v_slots integer[]; v_variants text[]; v_weights double precision[]; v_n integer := 0;
  v_tok1 text; v_tok2 text; v_tok3 text; v_tok4 text;
  v_pat1 text[]; v_pat2 text[]; v_pat3 text[]; v_pat4 text[];
  v_tsq tsquery := null;
  v_try_fts boolean := false;
  v_knn_limit integer := null;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_totals := (select jsonb_build_object('venues', venue_total, 'dishes', dish_total) from public.catalog_releases where id = v_release);

  if v_query is not null and char_length(v_query) < 2 then
    return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
  end if;

  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;

  v_like := '%' || replace(replace(replace(coalesce(v_query, ''), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  if v_query is not null then
    select coalesce(array_agg(t.slot order by t.slot, t.variant), '{}'), coalesce(array_agg(t.variant order by t.slot, t.variant), '{}'),
      coalesce(array_agg(t.weight order by t.slot, t.variant), '{}'), coalesce(max(t.slot), 0),
      max(t.variant) filter (where t.slot = 1 and t.is_token), max(t.variant) filter (where t.slot = 2 and t.is_token),
      max(t.variant) filter (where t.slot = 3 and t.is_token), max(t.variant) filter (where t.slot = 4 and t.is_token),
      array_agg(t.pattern) filter (where t.slot = 1), array_agg(t.pattern) filter (where t.slot = 2),
      array_agg(t.pattern) filter (where t.slot = 3), array_agg(t.pattern) filter (where t.slot = 4)
    into v_slots, v_variants, v_weights, v_n, v_tok1, v_tok2, v_tok3, v_tok4, v_pat1, v_pat2, v_pat3, v_pat4
    from app_private.catalog_search_terms(v_query) t;
    if v_n = 0 then
      return jsonb_build_object('items', '[]'::jsonb, 'next_cursor', null, 'release_id', v_release, 'match_count', 0, 'totals', v_totals);
    end if;
    v_tsq := app_private.catalog_fts_query(v_slots, v_variants, v_n);
    v_try_fts := v_tsq is not null;
  end if;

  v_food_patterns := coalesce((
    select array_agg('%' || replace(replace(replace(k.keyword, '\', '\\'), '%', '\%'), '_', '\_') || '%')
    from (
      select left(trim(raw.keyword), 40) as keyword
      from unnest(coalesce(p_food_keywords, '{}')) as raw(keyword)
      where nullif(trim(raw.keyword), '') is not null
      limit 12
    ) k
  ), '{}');

  v_fingerprint := md5(concat_ws('|', coalesce(lower(v_raw_query), ''), coalesce(p_lat::text, ''), coalesce(p_lng::text, ''), coalesce(p_radius_meters::text, ''), array_to_string(coalesce(p_cuisine_tags, '{}'), ','), array_to_string(coalesce(p_dietary_flags, '{}'), ','), array_to_string(coalesce(p_building_types, '{}'), ','), array_to_string(v_food_patterns, ','), coalesce(p_max_price::text, ''), p_open_only::text, p_sort, coalesce(p_building_id, '')));
  v_cursor := case when p_cursor is null then null else public.catalog_raw_cursor_value(p_cursor) end;
  if v_cursor is not null and ((v_cursor->>'release_id')::uuid <> v_release or v_cursor->>'fingerprint' <> v_fingerprint) then raise exception 'catalog cursor mismatch' using errcode = '22023'; end if;

  -- Fast GiST KNN path for Home nearby venues browse
  if v_n = 0 and p_sort = 'nearby' and v_point is not null and cardinality(v_food_patterns) = 0 and p_building_id is null and v_unit is null then
    v_knn_limit := 160;
    <<venue_browse_loop>>
    loop
      with candidates as materialized (
        select c.*,
          coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
          coalesce(c.main_price, c.min_price, 1000000)::double precision as price_key,
          0::double precision as relevance
        from (
          select k.*
          from public.catalog_raw_venue_cards k
          where k.release_id = v_release
            and (p_radius_meters is null or st_dwithin(k.listing_location, v_point, p_radius_meters))
            and (p_open_only = false or k.is_open)
            and (cardinality(coalesce(p_building_types, '{}')) = 0 or k.building_type = any(p_building_types))
            and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or k.cuisine_tags && p_cuisine_tags)
            and (cardinality(coalesce(p_dietary_flags, '{}')) = 0 or k.dietary_flags @> p_dietary_flags)
            and (p_max_price is null or coalesce(k.main_price, k.min_price) <= p_max_price)
            and (v_cursor is null or st_distance(k.listing_location, v_point)::integer >= (v_cursor->>'distance')::integer)
          order by k.listing_location <-> v_point
          limit case when v_knn_limit is not null then v_knn_limit end
        ) c
      ),
      page as materialized (
        select * from candidates c
        where v_cursor is null
          or c.computed_distance > (v_cursor->>'distance')::integer
          or (c.computed_distance = (v_cursor->>'distance')::integer and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))
        order by c.computed_distance asc, lower(c.name) asc, c.id asc
        limit v_limit + 1
      ),
      visible as (select * from page limit v_limit),
      tail as (select * from page offset v_limit limit 1),
      cursor_row as (
        select * from visible where exists (select 1 from tail)
        order by computed_distance desc, lower(name) desc, id desc limit 1
      )
      select
        coalesce(jsonb_agg(
          (to_jsonb(vis) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score')
            || jsonb_build_object('distance_meters', nullif(vis.computed_distance, 2147483647))
          order by vis.computed_distance asc, lower(vis.name) asc, vis.id asc
        ), '[]'::jsonb),
        (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'name', lower(name), 'distance', computed_distance, 'review_count', quality_review_count, 'score', computed_distance)) from cursor_row),
        (select count(*)::integer from (select 1 from candidates limit 100) capped)
      into v_items, v_next, v_match_count
      from visible vis;

      exit venue_browse_loop when v_knn_limit is null or coalesce(v_match_count, 0) >= 100;
      v_knn_limit := null;
    end loop venue_browse_loop;

    return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals);
  end if;

  <<venue_search_loop>>
  loop
    with nearby_ids as materialized (
      select v.id
      from public.catalog_raw_venue_cards v
      where v_point is not null and p_radius_meters is not null
        and v.release_id = v_release
        and st_dwithin(v.listing_location, v_point, p_radius_meters)
    ),
    fts_venue_ids as materialized (
      select v.id
      from public.catalog_raw_venue_cards v
      where v_n > 0 and v_try_fts
        and v.release_id = v_release
        and to_tsvector('simple', coalesce(v.name, '') || ' ' || coalesce(v.building_name, '')) @@ v_tsq
        and (v_point is null or p_radius_meters is null or v.id in (select id from nearby_ids))
    ),
    dish_term_hits as materialized (
      with name_hits as materialized (
        select n.venue_ids,
          app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, n.name, n.food_type) as s
        from public.catalog_dish_search_names n
        where v_n > 0 and n.release_id = v_release
          and (
            (v_try_fts and to_tsvector('simple', coalesce(n.name, '') || ' ' || coalesce(n.food_type, '')) @@ v_tsq)
            or (not v_try_fts and (
              (v_n >= 1 and (n.name ilike any(v_pat1) or n.food_type ilike any(v_pat1) or v_tok1 <% n.name or v_tok1 <% n.food_type))
              or (v_n >= 2 and (n.name ilike any(v_pat2) or n.food_type ilike any(v_pat2) or v_tok2 <% n.name or v_tok2 <% n.food_type))
              or (v_n >= 3 and (n.name ilike any(v_pat3) or n.food_type ilike any(v_pat3) or v_tok3 <% n.name or v_tok3 <% n.food_type))
              or (v_n >= 4 and (n.name ilike any(v_pat4) or n.food_type ilike any(v_pat4) or v_tok4 <% n.name or v_tok4 <% n.food_type))
            ))
          )
      )
      select u.venue_id, array[max(h.s[1]), max(h.s[2]), max(h.s[3]), max(h.s[4])] as scores
      from name_hits h
      cross join lateral unnest(h.venue_ids) as u(venue_id)
      where (v_point is null or p_radius_meters is null or u.venue_id in (select id from nearby_ids))
      group by u.venue_id
    ),
    food_matches as materialized (
      select distinct dc.venue_id
      from public.catalog_raw_dish_cards dc
      where cardinality(v_food_patterns) > 0
        and dc.release_id = v_release
        and (dc.food_type ilike any(v_food_patterns) or dc.food_category ilike any(v_food_patterns) or dc.name ilike any(v_food_patterns))
        and (v_point is null or p_radius_meters is null or st_dwithin(dc.listing_location, v_point, p_radius_meters))
    ),
    word1 as materialized (
      select dth.venue_id as id from dish_term_hits dth where not v_try_fts and v_n >= 1 and dth.scores[1] > 0
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 1 and c.release_id = v_release and c.name ilike any(v_pat1)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 1 and c.release_id = v_release and v_tok1 <% c.name
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 1 and c.release_id = v_release and c.building_name ilike any(v_pat1)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 1 and c.release_id = v_release and v_tok1 <% c.building_name
    ),
    word2 as materialized (
      select dth.venue_id as id from dish_term_hits dth where not v_try_fts and v_n >= 2 and dth.scores[2] > 0
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 2 and c.release_id = v_release and c.name ilike any(v_pat2)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 2 and c.release_id = v_release and v_tok2 <% c.name
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 2 and c.release_id = v_release and c.building_name ilike any(v_pat2)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 2 and c.release_id = v_release and v_tok2 <% c.building_name
    ),
    word3 as materialized (
      select dth.venue_id as id from dish_term_hits dth where not v_try_fts and v_n >= 3 and dth.scores[3] > 0
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 3 and c.release_id = v_release and c.name ilike any(v_pat3)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 3 and c.release_id = v_release and v_tok3 <% c.name
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 3 and c.release_id = v_release and c.building_name ilike any(v_pat3)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 3 and c.release_id = v_release and v_tok3 <% c.building_name
    ),
    word4 as materialized (
      select dth.venue_id as id from dish_term_hits dth where not v_try_fts and v_n >= 4 and dth.scores[4] > 0
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 4 and c.release_id = v_release and c.name ilike any(v_pat4)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 4 and c.release_id = v_release and v_tok4 <% c.name
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 4 and c.release_id = v_release and c.building_name ilike any(v_pat4)
      union select c.id from public.catalog_raw_venue_cards c where not v_try_fts and v_n >= 4 and c.release_id = v_release and v_tok4 <% c.building_name
    ),
    matching_ids as materialized (
      select id from fts_venue_ids where v_try_fts and v_n >= 1
      union
      select venue_id as id from dish_term_hits where v_try_fts and v_n >= 1
      union
      select w1.id from word1 w1
      where not v_try_fts and v_n >= 1
        and (v_n < 2 or w1.id in (select id from word2))
        and (v_n < 3 or w1.id in (select id from word3))
        and (v_n < 4 or w1.id in (select id from word4))
    ),
    candidates as materialized (
      select c.*,
        coalesce(st_distance(c.listing_location, v_point)::integer, 2147483647) as computed_distance,
        coalesce(c.main_price, c.min_price, 1000000)::double precision as price_key,
        round((case when v_query is null then 0::double precision
          else m.score
            + case when lower(c.name) = lower(v_query) then 0.1 when c.name ilike v_like then 0.05 else 0 end
            + coalesce(0.15 * exp(-st_distance(c.listing_location, v_point) / 3000.0), 0)
            + 0.04 * least(ln(1 + greatest(c.quality_review_count, 0)::double precision) / ln(51::double precision), 1)
            + 0.03 * least(greatest(c.quality_rating, 0)::double precision, 5) / 5
            + case when c.verification_status in ('verified', 'approved') then 0.02 else 0 end
            + case when c.image_url is not null then 0.01 else 0 end end)::numeric, 6)::double precision
            + case when c.menu_count > 0 or lower(c.name) = lower(v_query) then 1 else 0 end as relevance
      from public.catalog_raw_venue_cards c
      left join dish_term_hits dth on dth.venue_id = c.id
      left join food_matches fm on fm.venue_id = c.id
      cross join lateral (
        select case when v_n = 0 then 0::double precision
          else app_private.catalog_venue_match(v_slots, v_variants, v_weights, v_n, c.name, c.building_name, dth.scores) end as score
        offset 0
      ) m
      where c.release_id = v_release
        and (p_open_only = false or c.is_open)
        and (p_building_id is null or c.building_id = p_building_id)
        and (v_unit is null or app_private.catalog_search_unit(c.unit_number) = v_unit)
        and (cardinality(coalesce(p_building_types, '{}')) = 0 or c.building_type = any(p_building_types))
        and (cardinality(coalesce(p_cuisine_tags, '{}')) = 0 or c.cuisine_tags && p_cuisine_tags)
        and (cardinality(coalesce(p_dietary_flags, '{}')) = 0 or c.dietary_flags @> p_dietary_flags)
        and (cardinality(v_food_patterns) = 0 or fm.venue_id is not null)
        and (p_max_price is null or coalesce(c.main_price, c.min_price) <= p_max_price)
        and (v_point is null or p_radius_meters is null or c.id in (select id from nearby_ids))
        and (v_n = 0 or c.id in (select id from matching_ids))
        and (v_n = 0 or m.score > 0)
    ),
    page as materialized (
      select * from candidates c where v_cursor is null
        or (p_sort = 'nearby' and (c.computed_distance > (v_cursor->>'distance')::integer or (c.computed_distance = (v_cursor->>'distance')::integer and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
        or (p_sort = 'relevance' and (c.relevance < (v_cursor->>'score')::double precision or (c.relevance = (v_cursor->>'score')::double precision and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
        or (p_sort = 'price' and (c.price_key > (v_cursor->>'score')::double precision or (c.price_key = (v_cursor->>'score')::double precision and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))
        or (p_sort not in ('nearby', 'relevance', 'price') and (coalesce(c.quality_score, -1) < (v_cursor->>'score')::double precision or (coalesce(c.quality_score, -1) = (v_cursor->>'score')::double precision and (c.quality_review_count < (v_cursor->>'review_count')::integer or (c.quality_review_count = (v_cursor->>'review_count')::integer and (lower(c.name) > v_cursor->>'name' or (lower(c.name) = v_cursor->>'name' and c.id > v_cursor->>'id')))))))
      order by
        case when p_sort = 'nearby' then c.computed_distance end asc,
        case when p_sort = 'relevance' then c.relevance end desc,
        case when p_sort = 'price' then c.price_key end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(c.quality_score, -1) end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then c.quality_review_count end desc,
        lower(c.name) asc, c.id asc
      limit v_limit + 1
    ),
    visible as (select * from page limit v_limit),
    shown as (
      select vis.*, md.dish as matched_dish
      from visible vis
      left join lateral (
        select jsonb_build_object('id', dc.id, 'name', dc.name, 'price', dc.price, 'image_url', dc.image_url, 'verification_status', dc.verification_status) as dish
        from public.catalog_raw_dish_cards dc
        cross join lateral (
          select app_private.catalog_dish_term_scores(v_slots, v_variants, v_weights, dc.name, dc.food_type) as s
          offset 0
        ) t
        where v_n > 0 and dc.release_id = v_release and dc.venue_id = vis.id
          and t.s[1] + t.s[2] + t.s[3] + t.s[4] > 0
        order by t.s[1] + t.s[2] + t.s[3] + t.s[4] desc, dc.rating desc, dc.id
        limit 1
      ) md on true
    ),
    tail as (select * from page offset v_limit limit 1),
    cursor_row as (
      select * from visible where exists (select 1 from tail)
      order by
        case when p_sort = 'nearby' then computed_distance end desc,
        case when p_sort = 'relevance' then relevance end asc,
        case when p_sort = 'price' then price_key end desc,
        case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end asc,
        case when p_sort not in ('nearby', 'relevance', 'price') then quality_review_count end asc,
        lower(name) desc, id desc
      limit 1
    )
    select
      coalesce(jsonb_agg(
        (to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score')
          || jsonb_build_object('distance_meters', nullif(computed_distance, 2147483647))
        order by
          case when p_sort = 'nearby' then computed_distance end asc,
          case when p_sort = 'relevance' then relevance end desc,
          case when p_sort = 'price' then price_key end asc,
          case when p_sort not in ('nearby', 'relevance', 'price') then coalesce(quality_score, -1) end desc,
          case when p_sort not in ('nearby', 'relevance', 'price') then quality_review_count end desc,
          lower(name) asc, id asc
      ), '[]'::jsonb),
      count(*)::integer,
      (select public.catalog_raw_cursor(jsonb_build_object('release_id', v_release, 'fingerprint', v_fingerprint, 'id', id, 'name', lower(name), 'distance', computed_distance, 'review_count', quality_review_count, 'score', case when p_sort = 'nearby' then computed_distance else case when p_sort = 'relevance' then relevance else case when p_sort = 'price' then price_key else coalesce(quality_score, -1) end end end)) from cursor_row),
      (select count(*)::integer from (select 1 from candidates limit 100) capped)
    into v_items, v_count, v_next, v_match_count
    from shown visible;

    exit venue_search_loop when not v_try_fts or v_n = 0 or coalesce(v_count, 0) >= v_limit or v_cursor is not null;
    v_try_fts := false;
  end loop venue_search_loop;

  return jsonb_build_object('items', v_items, 'next_cursor', v_next, 'release_id', v_release, 'match_count', v_match_count, 'totals', v_totals);
end;
$$;

revoke all on function public.catalog_raw_venues_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text[], text[], text
) from public;
grant execute on function public.catalog_raw_venues_page(
  text, double precision, double precision, integer, text[], text[], numeric, boolean, text, text, uuid, integer, text[], text[], text
) to anon, authenticated, service_role;

-- 5. Fast catalog_first_letter_search (tighter pools + inline 6-axis taste arithmetic)
create or replace function public.catalog_first_letter_search(
  p_prefix text,
  p_user_vector double precision[] default null::double precision[],
  p_dietary_flags text[] default '{}'::text[],
  p_lat double precision default null::double precision,
  p_lng double precision default null::double precision,
  p_dish_limit integer default 12,
  p_stall_limit integer default 3,
  p_release_id uuid default null::uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set plan_cache_mode = 'force_custom_plan'
set jit = 'off'
as $$
declare
  v_release uuid;
  v_prefix text := lower(nullif(trim(coalesce(p_prefix, '')), ''));
  v_len integer;
  v_user uuid := auth.uid();
  v_flags text[] := array(select distinct lower(trim(f)) from unnest(coalesce(p_dietary_flags, '{}'::text[])) f where nullif(trim(f), '') is not null);
  v_needs text[];
  v_halal boolean;
  v_vector double precision[];
  v_u1 double precision; v_u2 double precision; v_u3 double precision;
  v_u4 double precision; v_u5 double precision; v_u6 double precision;
  v_wsum double precision;
  v_dish_limit integer := least(greatest(coalesce(p_dish_limit, 12), 1), 40);
  v_stall_limit integer := least(greatest(coalesce(p_stall_limit, 3), 0), 10);
  v_treat_limit integer;
  v_pool integer;
  v_point geography;
  v_dishes jsonb;
  v_stalls jsonb;
begin
  perform public.catalog_raw_require_authenticated();
  v_release := public.catalog_raw_release_for_read(p_release_id);
  v_len := char_length(v_prefix);
  if v_prefix is null or v_len > 2 then
    return jsonb_build_object('release_id', v_release, 'prefix', null, 'basis', 'popular',
      'dishes', '[]'::jsonb, 'stalls', '[]'::jsonb);
  end if;

  v_halal := 'halal' = any(v_flags);
  v_needs := array_remove(v_flags, 'halal');
  if v_user is not null and p_user_vector is not null and cardinality(p_user_vector) = 6
     and not exists (select 1 from unnest(p_user_vector) a where a is null or a = 'NaN'::double precision) then
    v_vector := array(select least(greatest(a, 0), 10) from unnest(p_user_vector) a);
    v_u1 := v_vector[1]; v_u2 := v_vector[2]; v_u3 := v_vector[3];
    v_u4 := v_vector[4]; v_u5 := v_vector[5]; v_u6 := v_vector[6];
    v_wsum := (1 + abs(v_u1 - 5)) + (1 + abs(v_u2 - 5)) + (1 + abs(v_u3 - 5))
            + (1 + abs(v_u4 - 5)) + (1 + abs(v_u5 - 5)) + (1 + abs(v_u6 - 5));
  end if;
  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;
  v_pool := case when cardinality(v_flags) > 0 then 500 else 180 end;
  v_treat_limit := ceil(v_dish_limit / 6.0)::integer;

  with pool as materialized (
    select p.id, row_number() over (order by p.q desc, p.review_count desc, p.id) as pop_rank
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.review_count
      from public.catalog_raw_dish_cards c
      where v_len = 1 and c.release_id = v_release and left(lower(c.name), 1) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id
      limit v_pool
    ) p
    union all
    select p.id, row_number() over (order by p.q desc, p.review_count desc, p.id)
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.review_count
      from public.catalog_raw_dish_cards c
      where v_len = 2 and c.release_id = v_release and left(lower(c.name), 2) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.review_count desc, c.id
      limit v_pool
    ) p
  ),
  cards as materialized (
    select c.*, pool.pop_rank,
      case when v_point is null then null else st_distance(c.listing_location, v_point)::integer end as computed_distance,
      lower(coalesce(c.food_category, '')) in ('drinks', 'beverages', 'bakery & desserts', 'desserts',
        'snacks & sides', 'snacks', 'bread', 'bread & pastries') as is_treat
    from pool
    join public.catalog_raw_dish_cards c on c.release_id = v_release and c.id = pool.id
    where c.dietary_flags @> v_needs
  ),
  history as (
    select a.dish_id, a.evidence::double precision as evidence, a.dismissed_until
    from public.user_dish_affinities a
    where v_user is not null and a.user_id = v_user
      and a.dish_id in (select id from cards)
  ),
  scored as (
    select c.*,
      (case when v_vector is null then 0.80 else 0.25 end)
        * (1 - (c.pop_rank - 1)::double precision / greatest((select count(*) from cards) - 1, 1))
      + case when v_vector is null then 0 else 0.55 * coalesce(
          case when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then null
          else 0.5 + (
            (
              (1 + abs(v_u1 - 5)) * greatest(0, 1 - abs(v_u1 - coalesce(dtv.sweet, 5)) / 5)
              + (1 + abs(v_u2 - 5)) * greatest(0, 1 - abs(v_u2 - coalesce(dtv.spicy, 5)) / 5)
              + (1 + abs(v_u3 - 5)) * greatest(0, 1 - abs(v_u3 - coalesce(dtv.sour, 5)) / 5)
              + (1 + abs(v_u4 - 5)) * greatest(0, 1 - abs(v_u4 - coalesce(dtv.salty, 5)) / 5)
              + (1 + abs(v_u5 - 5)) * greatest(0, 1 - abs(v_u5 - coalesce(dtv.rich, 5)) / 5)
              + (1 + abs(v_u6 - 5)) * greatest(0, 1 - abs(v_u6 - coalesce(dtv.aromatic, 5)) / 5)
            ) / v_wsum - 0.5
          ) * least(greatest(coalesce(dtv.confidence, 0)::double precision, 0), 1)
          end, 0.5) end
      + case when c.computed_distance is null then 0 else 0.10 * exp(-c.computed_distance / 3000.0) end
      + 0.10 * greatest(coalesce(h.evidence / (2 + abs(h.evidence)), 0), 0)
      + case when c.image_url is not null then 0.03 else 0 end as score
    from cards c
    left join history h on h.dish_id = c.id
    left join public.dish_taste_vectors dtv on v_vector is not null and dtv.dish_id = c.id
    where h.dish_id is null or not (coalesce(h.dismissed_until > now(), false) or h.evidence < 0)
  ),
  per_stall as (
    select s.*, row_number() over (partition by s.venue_id order by s.score desc, s.pop_rank) as stall_rank
    from scored s
  ),
  screened as materialized (
    select b.*
    from (
      select ps.* from per_stall ps
      where ps.stall_rank = 1
      order by coalesce(ps.dietary_flags, '{}'::text[]) @> array['halal']::text[] desc, ps.is_treat, ps.score desc, ps.pop_rank
      limit case when v_halal then 5 * (v_dish_limit + v_treat_limit) end
    ) b
    left join public.dishes d on v_halal and d.id = b.id
    where not v_halal or case d.dietary_status->'flags'->>'halal'
      when 'yes' then true
      when 'no' then false
      else coalesce(b.dietary_flags, '{}'::text[]) @> array['halal']::text[]
    end
  ),
  picked as (
    select s.*, row_number() over (partition by s.is_treat order by s.score desc, s.pop_rank) as course_rank
    from screened s
  ),
  listed as (
    select p.*, count(*) filter (where not p.is_treat) over () as meal_count
    from picked p
  )
  select coalesce(jsonb_agg(
    (to_jsonb(l) - 'listing_location' - 'quality_score' - 'pop_rank' - 'computed_distance' - 'is_treat'
      - 'score' - 'stall_rank' - 'course_rank' - 'meal_count')
      || jsonb_build_object('distance_meters', l.computed_distance)
    order by l.is_treat, l.score desc, l.pop_rank), '[]'::jsonb)
  into v_dishes
  from listed l
  where (not l.is_treat and l.course_rank <= v_dish_limit)
    or (l.is_treat and l.course_rank <= greatest(v_treat_limit, v_dish_limit - least(l.meal_count, v_dish_limit)));

  with stall_pool as materialized (
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id) as pop_rank
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 1 and c.release_id = v_release and left(lower(c.name), 1) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 40
    ) p
    union all
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id)
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 2 and c.release_id = v_release and left(lower(c.name), 2) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 40
    ) p
  ),
  stall_cards as materialized (
    select c.*, sp.pop_rank,
      case when v_point is null then null else st_distance(c.listing_location, v_point)::integer end as computed_distance
    from stall_pool sp
    join public.catalog_raw_venue_cards c on c.release_id = v_release and c.id = sp.id
  ),
  stall_scored as (
    select s.*,
      0.85 * (1 - (s.pop_rank - 1)::double precision / greatest((select count(*) from stall_cards) - 1, 1))
      + case when s.computed_distance is null then 0 else 0.15 * exp(-s.computed_distance / 3000.0) end as score
    from stall_cards s
  ),
  stall_named as (
    select s.*, row_number() over (partition by lower(s.name) order by s.score desc, s.pop_rank) as name_rank
    from stall_scored s
  ),
  stall_listed as (
    select s.* from stall_named s where s.name_rank = 1
    order by s.score desc, s.pop_rank
    limit v_stall_limit
  )
  select coalesce(jsonb_agg(
    (to_jsonb(s) - 'listing_location' - 'quality_score' - 'pop_rank' - 'computed_distance' - 'score' - 'name_rank')
      || jsonb_build_object('distance_meters', s.computed_distance)
    order by s.score desc, s.pop_rank), '[]'::jsonb)
  into v_stalls
  from stall_listed s;

  return jsonb_build_object(
    'release_id', v_release, 'prefix', v_prefix,
    'basis', case when v_vector is null then 'popular' else 'taste' end,
    'dishes', v_dishes, 'stalls', v_stalls
  );
end;
$$;

revoke all on function public.catalog_first_letter_search(
  text, double precision[], text[], double precision, double precision, integer, integer, uuid
) from public;
grant execute on function public.catalog_first_letter_search(
  text, double precision[], text[], double precision, double precision, integer, integer, uuid
) to anon, authenticated, service_role;
