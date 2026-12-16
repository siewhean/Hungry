-- smoke: supabase/smoke/speed_round8_stall_search_names.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead, with a same-answers check inside the applying transaction.
-- Speed audit 2026-12-16, round 8 (thread "Speed up data loading across the Hungry app").
-- After round 7 the stall search dish word step still checks every dish row whose name or food type
-- the trigram indexes point at: for "chicken rice" about 41,000 rows a release on the live database,
-- each rechecked and then filtered again with ilike and word similarity for every query word. That
-- per row check is most of what is left (about half a second). The check depends only on the dish's
-- name and food type, and those 41,000 dishes have only about 5,000 to 6,000 distinct pairs between
-- them (chain menus, "Chicken Rice" at many stalls).
-- catalog_dish_search_names keeps one row per release and distinct (name, food type), with the list
-- of stalls that sell a dish of that name and food type. The word step now checks and scores each
-- pair once and gives each of its stalls the pair's score, keeping the best per stall, as before.
-- Triggers on the card table keep it in step with every insert, update and delete (publishing,
-- holds, one-off fixes); removing a release removes its rows. Answers are unchanged.
-- Rollback: supabase/rollbacks/20261217095000_speed_round8_stall_search_names.down.sql.

-- Check first that stall search is at round 7 (or already at round 8), before creating anything.
do $check$
declare v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
begin
  if strpos(v_def, 'one row per distinct dish name and food type (round 8)') = 0
     and strpos(v_def, 'Scored once per distinct name and food type (round 7)') = 0 then
    raise exception 'stall search is not at round 7 (apply round 7 first); round 8 not applied';
  end if;
end
$check$;

create or replace function app_private.catalog_dish_name_key(p_name text, p_food_type text)
returns uuid
language sql
immutable
parallel safe
as $$ select md5(jsonb_build_array(p_name, p_food_type)::text)::uuid $$;
revoke all on function app_private.catalog_dish_name_key(text, text) from public, anon, authenticated;

create table if not exists public.catalog_dish_search_names (
  release_id uuid not null references public.catalog_releases(id) on delete cascade,
  name_key uuid not null, -- app_private.catalog_dish_name_key(name, food_type)
  name text not null,
  food_type text,
  venue_ids text[] not null,
  primary key (release_id, name_key)
);
alter table public.catalog_dish_search_names enable row level security;
revoke all on table public.catalog_dish_search_names from public, anon, authenticated;
comment on table public.catalog_dish_search_names is
  'One row per release and distinct dish (name, food type), with the stalls that sell such a dish, for stall search word matching. Kept in step by triggers on catalog_raw_dish_cards.';

create or replace function app_private.catalog_dish_search_names_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_catalog
as $$
declare
  -- (release, name key, stall) of the rows taken away.
  v_rel uuid[] := '{}';
  v_key uuid[] := '{}';
  v_venue text[] := '{}';
begin
  -- Rows taken away: a stall leaves a name's list only if it no longer has any dish of that name and
  -- food type. Rows of a release that is itself being removed are skipped (its rows go with it).
  -- An update counts only rows whose stall, name or food type changed.
  if tg_op = 'DELETE' then
    select coalesce(array_agg(g.release_id), '{}'), coalesce(array_agg(g.name_key), '{}'), coalesce(array_agg(g.venue_id), '{}')
    into v_rel, v_key, v_venue
    from (
      select distinct o.release_id, app_private.catalog_dish_name_key(o.name, o.food_type) as name_key, o.venue_id
      from old_rows o
      where o.release_id in (select r.id from public.catalog_releases r)
    ) g;
  elsif tg_op = 'UPDATE' then
    select coalesce(array_agg(g.release_id), '{}'), coalesce(array_agg(g.name_key), '{}'), coalesce(array_agg(g.venue_id), '{}')
    into v_rel, v_key, v_venue
    from (
      select distinct o.release_id, app_private.catalog_dish_name_key(o.name, o.food_type) as name_key, o.venue_id
      from old_rows o
      where not exists (
        select 1 from new_rows n
        where n.release_id = o.release_id and n.id = o.id and n.venue_id = o.venue_id
          and n.name = o.name and n.food_type is not distinct from o.food_type)
    ) g;
  end if;
  if cardinality(v_rel) > 0 then
    -- Lock the affected rows first, so the check below reads other sessions' finished changes.
    perform 1
    from public.catalog_dish_search_names t
    where (t.release_id, t.name_key) in (select g.release_id, g.name_key from unnest(v_rel, v_key) as g(release_id, name_key))
    order by t.release_id, t.name_key
    for update of t;
    update public.catalog_dish_search_names t
    set venue_ids = x.kept
    from (
      select t2.release_id, t2.name_key, array(
          select v from unnest(t2.venue_ids) as v
          where v <> all(k.venues)
             or exists (
               select 1 from public.catalog_raw_dish_cards c
               where c.release_id = t2.release_id and c.venue_id = v
                 and c.name = t2.name and c.food_type is not distinct from t2.food_type)
          order by v) as kept
      from public.catalog_dish_search_names t2
      join (
        select g.release_id, g.name_key, array_agg(g.venue_id) as venues
        from unnest(v_rel, v_key, v_venue) as g(release_id, name_key, venue_id)
        group by g.release_id, g.name_key
      ) k on k.release_id = t2.release_id and k.name_key = t2.name_key
    ) x
    where t.release_id = x.release_id and t.name_key = x.name_key and t.venue_ids is distinct from x.kept;
    delete from public.catalog_dish_search_names t
    where cardinality(t.venue_ids) = 0
      and (t.release_id, t.name_key) in (select g.release_id, g.name_key from unnest(v_rel, v_key) as g(release_id, name_key));
  end if;
  -- Rows added: their stalls join the name's list.
  if tg_op = 'INSERT' then
    insert into public.catalog_dish_search_names as t (release_id, name_key, name, food_type, venue_ids)
    select n.release_id, app_private.catalog_dish_name_key(n.name, n.food_type), n.name, n.food_type,
      array_agg(distinct n.venue_id order by n.venue_id)
    from new_rows n
    group by n.release_id, n.name, n.food_type
    order by 1, 2
    on conflict (release_id, name_key) do update
      set venue_ids = array(select distinct u from unnest(t.venue_ids || excluded.venue_ids) as u order by u)
      where not t.venue_ids @> excluded.venue_ids;
  elsif tg_op = 'UPDATE' then
    insert into public.catalog_dish_search_names as t (release_id, name_key, name, food_type, venue_ids)
    select n.release_id, app_private.catalog_dish_name_key(n.name, n.food_type), n.name, n.food_type,
      array_agg(distinct n.venue_id order by n.venue_id)
    from new_rows n
    where not exists (
      select 1 from old_rows o
      where o.release_id = n.release_id and o.id = n.id and o.venue_id = n.venue_id
        and o.name = n.name and o.food_type is not distinct from n.food_type)
    group by n.release_id, n.name, n.food_type
    order by 1, 2
    on conflict (release_id, name_key) do update
      set venue_ids = array(select distinct u from unnest(t.venue_ids || excluded.venue_ids) as u order by u)
      where not t.venue_ids @> excluded.venue_ids;
  end if;
  return null;
end;
$$;
revoke all on function app_private.catalog_dish_search_names_sync() from public, anon, authenticated;

drop trigger if exists catalog_dish_search_names_ins on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_names_upd on public.catalog_raw_dish_cards;
drop trigger if exists catalog_dish_search_names_del on public.catalog_raw_dish_cards;
create trigger catalog_dish_search_names_ins after insert on public.catalog_raw_dish_cards
  referencing new table as new_rows for each statement execute function app_private.catalog_dish_search_names_sync();
create trigger catalog_dish_search_names_upd after update on public.catalog_raw_dish_cards
  referencing old table as old_rows new table as new_rows for each statement execute function app_private.catalog_dish_search_names_sync();
create trigger catalog_dish_search_names_del after delete on public.catalog_raw_dish_cards
  referencing old table as old_rows for each statement execute function app_private.catalog_dish_search_names_sync();

-- Fill it from every stored release, once: the triggers above keep it current from then on, so a
-- second run leaves it as it is.
insert into public.catalog_dish_search_names (release_id, name_key, name, food_type, venue_ids)
select c.release_id, app_private.catalog_dish_name_key(c.name, c.food_type), c.name, c.food_type,
  array_agg(distinct c.venue_id order by c.venue_id)
from public.catalog_raw_dish_cards c
where not exists (select 1 from public.catalog_dish_search_names)
group by c.release_id, c.name, c.food_type;

-- fastupdate off: new rows go straight into the index, so searches right after a publish never have
-- to read through a list of pending index entries.
create index if not exists catalog_dish_search_names_name_trgm_idx
  on public.catalog_dish_search_names using gin (name gin_trgm_ops) with (fastupdate = off);
create index if not exists catalog_dish_search_names_food_type_trgm_idx
  on public.catalog_dish_search_names using gin (food_type gin_trgm_ops) with (fastupdate = off);
analyze public.catalog_dish_search_names;

-- Stall search reads it in its dish word step.
do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_venues_page'::regproc);
  v_start text := E'  with dish_term_hits as materialized (\n';
  v_end text := E'    group by h.venue_id\n  ), food_matches as materialized (\n';
  v_i integer;
  v_j integer;
  v_old text;
  -- The round 7 word step, exactly as round 7 wrote it.
  v_round7 text := $old$  with dish_term_hits as materialized (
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
$old$;
  v_new text := $new$  with dish_term_hits as materialized (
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
  ), food_matches as materialized (
$new$;
begin
  if strpos(v_def, 'one row per distinct dish name and food type (round 8)') > 0 then
    raise notice 'round 8 already applied';
    return;
  end if;
  v_i := strpos(v_def, v_start);
  v_j := strpos(v_def, v_end);
  if v_i = 0 or v_j = 0 or v_j < v_i
     or strpos(substr(v_def, v_i + 1), v_start) > 0
     or strpos(substr(v_def, v_j + 1), v_end) > 0 then
    raise exception 'catalog_raw_venues_page is not the expected version; round 8 not applied';
  end if;
  v_old := substr(v_def, v_i, v_j + length(v_end) - v_i);
  if v_old is distinct from v_round7 then
    raise exception 'stall search word step is not the round 7 version (apply round 7 first); round 8 not applied';
  end if;
  create table if not exists app_private.speed_round8_venues_backup (saved_at timestamptz primary key default clock_timestamp(), definition text not null);
  insert into app_private.speed_round8_venues_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
