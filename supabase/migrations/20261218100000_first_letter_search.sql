-- smoke: supabase/smoke/first_letter_search.sql
-- no-rehearsal: staging rehearsal compares with the hosted copy, which stopped being production at the Oracle cutover; to be applied to the live Oracle database by hand with the owner's go-ahead, after the local lab run recorded in the commit.
-- Rollback: supabase/rollbacks/20261218100000_first_letter_search.down.sql.
--
-- Search answers from the first letter (owner, 2026-12-17: "I want the search results to appear
-- after the user types in the first letter. The results appeared should be personalised and based
-- on the understanding of the user or what is popular.").
--
-- The dish and stall searches (catalog_raw_dishes_page / catalog_raw_venues_page) refuse one letter
-- and are at their slowest on two: trigram matching needs three letters, so one or two letters match
-- most of the catalogue and every match is scored. Those functions and catalog_suggest are NOT
-- changed here (another change is about to rework the two pages). This adds one new read for one or
-- two typed letters, and four indexes for it:
--
--   public.catalog_first_letter_search(p_prefix, p_user_vector, p_dietary_flags, p_lat, p_lng,
--     p_dish_limit, p_stall_limit, p_release_id) returns jsonb
--     { release_id, prefix, basis: 'taste' | 'popular', dishes: [dish card], stalls: [stall card] }
--
-- What it lists: dish and stall cards of the release whose name starts with the typed letters
-- (case-insensitive), as the same card rows the search pages return (to_jsonb of the card minus
-- listing_location and quality_score, plus distance_meters from the caller). Cards are only ever
-- written at publish with rights-checked photos and displayable menus, so the same release and the
-- same card rows mean the same display rules as the pages. Dietary needs filter the way the dish
-- page filters them (every need from the card's tags; halal from the dish's own status, else the
-- card's tag).
--
-- How it ranks:
--   1. A pool: the most popular cards for the letters in the catalogue's own "quality" order
--      (quality_score, then review count, as p_sort 'quality'), 400 of them (1,000 when a dietary
--      need will filter some out). Each pool is one walk down an index on the first one or two
--      letters, so the cost does not grow with how many dishes start with the letter.
--   2. Signed in: dishes the diner turned down ("Not for me", or net negative food history in
--      user_dish_affinities) are dropped; dishes they ate or liked get a small lift.
--   3. With a palate (p_user_vector, only for a signed-in diner; the app sends it only when it
--      trusts the palate, as for "Closest to your taste"): the taste fit is the app's own palate
--      match (tasteMatchPercent: per-axis agreement, weighted towards the axes the diner feels
--      strongly about) on the dish's taste vector, pulled towards neutral by its confidence;
--      placeholder vectors count as neutral. score = 0.55 taste + 0.25 popularity + 0.10 near
--      + 0.10 history. Without one (guests, no profile): 0.80 popularity + 0.10 near + 0.10 history.
--      Popularity is the pool position (1 for the most popular). A photo adds 0.03.
--   4. One dish per stall (its best; for a halal need, the best few are then checked against the
--      dish's own halal status), then meals first: lunch and dinner dishes fill the list by
--      score, and drinks, desserts, breads and snacks (by the labelled food group) come after them:
--      the places meals leave empty, plus one for every six places, so the app can show one now
--      and then. The app sets the final order with its own course classifier
--      (src/features/discover/dishCourse.ts), which also reads names and stall brands.
--   Stalls: the most popular stalls for the letters (one per name, so a chain shows once), the
--   nearer one first when popularity is close.
--
-- Speed: two 1-letter and two 2-letter btree indexes on the card tables (release first, so only
-- the live release is walked; about 30 MB per release for each dish index and 3 MB for each stall
-- index). On the local lab copy (Postgres 16, 307,884 dish cards and 44,075 stalls per release),
-- for a, k, c, n and z: 11-18 ms warm, 28-75 ms for the first call on a new connection, and
-- 160-270 ms after a restart with the disk cache dropped (guest or signed in with a palate); with a
-- halal need 23-30 ms warm and about 400 ms cold. Safe to run twice: the indexes are created only
-- when missing. To avoid holding the card tables' write lock while they build, build them
-- concurrently ahead of time:
--   create index concurrently catalog_raw_dish_cards_first_letter_idx on public.catalog_raw_dish_cards (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
--   create index concurrently catalog_raw_dish_cards_first_two_letters_idx on public.catalog_raw_dish_cards (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
--   create index concurrently catalog_raw_venue_cards_first_letter_idx on public.catalog_raw_venue_cards (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);
--   create index concurrently catalog_raw_venue_cards_first_two_letters_idx on public.catalog_raw_venue_cards (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);

set local lock_timeout = '10s';

do $idx$
begin
  if to_regclass('public.catalog_raw_dish_cards_first_letter_idx') is null then
    create index catalog_raw_dish_cards_first_letter_idx on public.catalog_raw_dish_cards
      (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
  end if;
  if to_regclass('public.catalog_raw_dish_cards_first_two_letters_idx') is null then
    create index catalog_raw_dish_cards_first_two_letters_idx on public.catalog_raw_dish_cards
      (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, review_count desc, id);
  end if;
  if to_regclass('public.catalog_raw_venue_cards_first_letter_idx') is null then
    create index catalog_raw_venue_cards_first_letter_idx on public.catalog_raw_venue_cards
      (release_id, left(lower(name), 1), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);
  end if;
  if to_regclass('public.catalog_raw_venue_cards_first_two_letters_idx') is null then
    create index catalog_raw_venue_cards_first_two_letters_idx on public.catalog_raw_venue_cards
      (release_id, left(lower(name), 2), coalesce(quality_score, -1::double precision) desc, quality_review_count desc, id);
  end if;
end;
$idx$;

create or replace function public.catalog_first_letter_search(
  p_prefix text,
  p_user_vector double precision[] default null,
  p_dietary_flags text[] default '{}'::text[],
  p_lat double precision default null,
  p_lng double precision default null,
  p_dish_limit integer default 12,
  p_stall_limit integer default 3,
  p_release_id uuid default null
)
returns jsonb
language plpgsql
-- VOLATILE like the other rate-limited reads (20261022130000): PostgREST runs a STABLE function in a
-- read-only transaction, where the rate limiter cannot count the call.
volatile
security definer
set search_path = public, extensions
-- The letters are compared as constants, so each read walks the one index for its length.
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
  -- One or two letters only: from three letters on the app uses the full searches.
  if v_prefix is null or v_len > 2 then
    return jsonb_build_object('release_id', v_release, 'prefix', null, 'basis', 'popular',
      'dishes', '[]'::jsonb, 'stalls', '[]'::jsonb);
  end if;

  v_halal := 'halal' = any(v_flags);
  v_needs := array_remove(v_flags, 'halal');
  -- A palate counts only for a signed-in diner (guests get what is popular) and only as six axes.
  if v_user is not null and p_user_vector is not null and cardinality(p_user_vector) = 6
     and not exists (select 1 from unnest(p_user_vector) a where a is null or a = 'NaN'::double precision) then
    v_vector := array(select least(greatest(a, 0), 10) from unnest(p_user_vector) a);
  end if;
  if p_lat is not null and p_lng is not null then
    v_point := st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography;
  end if;
  v_pool := case when cardinality(v_flags) > 0 then 1000 else 400 end;
  v_treat_limit := ceil(v_dish_limit / 6.0)::integer;

  with pool as materialized (
    -- The most popular cards for the letters, in the catalogue's own quality order, walked from the
    -- index for this many letters (each branch is one index walk; the other branch reads nothing).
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
  ), cards as materialized (
    select c.*, pool.pop_rank,
      case when v_point is null then null
        else st_distance(c.listing_location, v_point)::integer end as computed_distance,
      lower(coalesce(c.food_category, '')) in ('drinks', 'beverages', 'bakery & desserts', 'desserts',
        'snacks & sides', 'snacks', 'bread', 'bread & pastries') as is_treat
    from pool
    join public.catalog_raw_dish_cards c on c.release_id = v_release and c.id = pool.id
    where c.dietary_flags @> v_needs
  ), history as (
    -- The diner's food history (signed in only): turned-down dishes go, eaten or liked ones rise.
    select a.dish_id, a.evidence::double precision as evidence, a.dismissed_until
    from public.user_dish_affinities a
    where v_user is not null and a.user_id = v_user
      and a.dish_id in (select id from cards)
  ), scored as (
    select c.*,
      (case when v_vector is null then 0.80 else 0.25 end)
        * (1 - (c.pop_rank - 1)::double precision / greatest((select count(*) from cards) - 1, 1))
      + case when v_vector is null then 0 else 0.55 * coalesce(t.fit, 0.5) end
      + case when c.computed_distance is null then 0 else 0.10 * exp(-c.computed_distance / 3000.0) end
      + 0.10 * greatest(coalesce(h.evidence / (2 + abs(h.evidence)), 0), 0)
      + case when c.image_url is not null then 0.03 else 0 end as score
    from cards c
    left join history h on h.dish_id = c.id
    left join public.dish_taste_vectors dtv on v_vector is not null and dtv.dish_id = c.id
    cross join lateral (
      -- tasteMatchPercent (src/lib/ai/tasteEngine.ts) on 0-1, pulled to 0.5 by the vector's confidence.
      select case
        when dtv.dish_id is null or coalesce(dtv.source, 'default') = 'default' then null
        else 0.5 + (m.fit - 0.5) * least(greatest(coalesce(dtv.confidence, 0)::double precision, 0), 1)
      end as fit
      from (
        select sum((1 + abs(u.v - 5)) * greatest(0, 1 - abs(u.v - u.dv) / 5)) / sum(1 + abs(u.v - 5)) as fit
        from unnest(v_vector, array[coalesce(dtv.sweet, 5), coalesce(dtv.spicy, 5), coalesce(dtv.sour, 5),
          coalesce(dtv.salty, 5), coalesce(dtv.rich, 5), coalesce(dtv.aromatic, 5)]::double precision[]) as u(v, dv)
        where v_vector is not null
      ) m
    ) t
    where h.dish_id is null or not (coalesce(h.dismissed_until > now(), false) or h.evidence < 0)
  ), per_stall as (
    select s.*, row_number() over (partition by s.venue_id order by s.score desc, s.pop_rank) as stall_rank
    from scored s
  ), screened as materialized (
    -- Halal is read from the dish's own status, else the card's tag (as the dish page reads it). Only
    -- the best few stalls' dishes are looked up (cards tagged halal first, as they mostly pass),
    -- which is all the list can show.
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
  ), picked as (
    select s.*, row_number() over (partition by s.is_treat order by s.score desc, s.pop_rank) as course_rank
    from screened s
  ), listed as (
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
  -- Meals fill the list first; treats take the places meals leave, and a few more (one for every
  -- six places) so the app can show one now and then.
  where (not l.is_treat and l.course_rank <= v_dish_limit)
    or (l.is_treat and l.course_rank <= greatest(v_treat_limit, v_dish_limit - least(l.meal_count, v_dish_limit)));

  with stall_pool as materialized (
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id) as pop_rank
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 1 and c.release_id = v_release and left(lower(c.name), 1) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 100
    ) p
    union all
    select p.id, row_number() over (order by p.q desc, p.qrc desc, p.id)
    from (
      select c.id, coalesce(c.quality_score, -1::double precision) as q, c.quality_review_count as qrc
      from public.catalog_raw_venue_cards c
      where v_stall_limit > 0 and v_len = 2 and c.release_id = v_release and left(lower(c.name), 2) = v_prefix
      order by coalesce(c.quality_score, -1::double precision) desc, c.quality_review_count desc, c.id
      limit 100
    ) p
  ), stall_cards as materialized (
    select c.*, sp.pop_rank,
      case when v_point is null then null
        else st_distance(c.listing_location, v_point)::integer end as computed_distance
    from stall_pool sp
    join public.catalog_raw_venue_cards c on c.release_id = v_release and c.id = sp.id
  ), stall_scored as (
    select s.*,
      0.85 * (1 - (s.pop_rank - 1)::double precision / greatest((select count(*) from stall_cards) - 1, 1))
      + case when s.computed_distance is null then 0 else 0.15 * exp(-s.computed_distance / 3000.0) end as score
    from stall_cards s
  ), stall_named as (
    -- A chain shows once: its best (or, when close, nearest) outlet.
    select s.*, row_number() over (partition by lower(s.name) order by s.score desc, s.pop_rank) as name_rank
    from stall_scored s
  ), stall_listed as (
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
    'release_id', v_release,
    'prefix', v_prefix,
    'basis', case when v_vector is null then 'popular' else 'taste' end,
    'dishes', v_dishes,
    'stalls', v_stalls
  );
end;
$$;

comment on function public.catalog_first_letter_search(text, double precision[], text[], double precision, double precision, integer, integer, uuid) is
  'Search answers for one or two typed letters: popular (or palate-ranked for a signed-in diner) dishes and stalls whose name starts with them, meals first, one dish per stall. 20261218100000_first_letter_search.';

revoke all on function public.catalog_first_letter_search(text, double precision[], text[], double precision, double precision, integer, integer, uuid) from public;
grant execute on function public.catalog_first_letter_search(text, double precision[], text[], double precision, double precision, integer, integer, uuid) to anon, authenticated;

-- One read per new letter typed (the app waits 200 ms and keeps each answer a minute), the same
-- order of calls as search suggestions.
insert into app_private.request_rate_rules (route, anon_per_minute, user_per_minute, note)
values ('rpc/catalog_first_letter_search', 150, 200, 'first-letter search answers (one or two letters; 200 ms debounce and a 1 minute cache in the app)')
on conflict (route) do update
set anon_per_minute = excluded.anon_per_minute,
    user_per_minute = excluded.user_per_minute,
    note = excluded.note;
