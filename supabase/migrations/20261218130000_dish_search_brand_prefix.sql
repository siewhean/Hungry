-- smoke: supabase/smoke/dish_search_one_per_brand.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; applied to the live Oracle database by hand with the owner's go-ahead.
-- Dish search groups a chain's outlets that add a place to the stall name (round 14, thread
-- "Speed up data loading across the Hungry app"; owner's yes, Dec 18).
--
-- Round 13 listed a dish once per stall name, so "East Treasure Chinese Restaurant" and
-- "East Treasure Chinese Restaurant Hdb Hub" still both listed Mini Buddha Jumps Over the Wall.
-- Now an outlet whose stall name starts with the whole name of another stall that has the same
-- dish (whole words, at least 6 letters) counts as that chain, and only the closest is listed.
-- Only the round 13 grouping step changes, and the change stops if it is not found exactly once.
-- The round 13 body is kept in app_private.dish_search_brand_prefix_backup.
-- Rollback: supabase/rollbacks/20261218130000_dish_search_brand_prefix.down.sql (back to round 13).

create table if not exists app_private.dish_search_brand_prefix_backup (
  saved_at timestamptz not null default now(),
  definition text not null
);
revoke all on table app_private.dish_search_brand_prefix_backup from public, anon, authenticated;

do $patch$
declare
  v_def text := pg_get_functiondef('public.catalog_raw_dishes_page'::regproc);
  v_old text := $o$  ), one_per_brand as materialized (
    -- One card per dish per chain: of the outlets with the same stall name and dish name, only the
    -- closest is listed (halal-confirmed first when filtering for halal). A stall's own menu is not grouped.
    select distinct on (
      case when p_venue_id is not null then c.id
        else coalesce(nullif(lower(regexp_replace(coalesce(c.venue_name, ''), '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.venue_id) end,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id)
    ) c.*
    from candidates c
    order by
      case when p_venue_id is not null then c.id
        else coalesce(nullif(lower(regexp_replace(coalesce(c.venue_name, ''), '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.venue_id) end,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id),
      (v_halal_filter and not c.search_halal_confirmed),
      c.computed_distance, c.id
  ), page as materialized (
    select * from one_per_brand c
$o$;
  v_new text := $n$  ), dish_keys as materialized (
    -- Stall and dish names compared without case, spaces or punctuation (stall words kept apart).
    -- A stall's own menu is not grouped (each dish is its own key).
    select c.id,
      case when p_venue_id is not null then c.id
        else coalesce(nullif(btrim(regexp_replace(lower(coalesce(c.venue_name, '')), '[[:space:][:punct:]™®©]+', ' ', 'g')), ''), c.venue_id) end as k_stall,
      coalesce(nullif(lower(regexp_replace(c.name, '[[:space:][:punct:]™®©]+', '', 'g')), ''), c.id) as k_dish
    from candidates c
  ), stall_names as materialized (
    select distinct k.k_dish, k.k_stall from dish_keys k
  ), brand_of as materialized (
    -- An outlet whose stall name starts with another matching stall's whole name (at least 6 letters)
    -- counts as that chain: "East Treasure Chinese Restaurant Hdb Hub" is "East Treasure Chinese Restaurant".
    select distinct on (s.k_dish, s.k_stall) s.k_dish, s.k_stall, coalesce(p.k_stall, s.k_stall) as k_brand
    from stall_names s
    left join lateral (
      select array_to_string(x.w[1:i], ' ') as pre, i
      from (select string_to_array(s.k_stall, ' ') as w) x, generate_series(1, cardinality(x.w) - 1) as i
    ) pr on true
    left join stall_names p on p.k_dish = s.k_dish and p.k_stall = pr.pre and length(pr.pre) >= 6
    order by s.k_dish, s.k_stall, (p.k_stall is null), pr.i
  ), one_per_brand as materialized (
    -- One card per dish per chain: of the chain's outlets with the same dish, only the closest is
    -- listed (halal-confirmed first when filtering for halal).
    select distinct on (b.k_brand, k.k_dish) c.*
    from candidates c
    join dish_keys k on k.id = c.id
    join brand_of b on b.k_dish = k.k_dish and b.k_stall = k.k_stall
    order by b.k_brand, k.k_dish, (v_halal_filter and not c.search_halal_confirmed), c.computed_distance, c.id
  ), page as materialized (
    select * from one_per_brand c
$n$;
begin
  if strpos(v_def, 'brand_of as materialized') > 0 then
    raise notice 'dish search already groups outlets by chain name; nothing to do';
    return;
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'dish search does not have the round 13 grouping exactly once (apply round 13 first, or it was changed by someone else); nothing was changed';
  end if;
  insert into app_private.dish_search_brand_prefix_backup (definition) values (v_def);
  execute replace(v_def, v_old, v_new);
end
$patch$;
notify pgrst, 'reload schema';
