-- Undoes 20261216230000_speed_round2_catalog: takes the "Nearest" bound back out of
-- catalog_raw_dishes_page, restores the two dropped indexes and drops the release-scoped location indexes.
set local lock_timeout = '10s';

do $patch$
declare
  v_fn constant regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_start integer;
  v_end integer;
begin
  if position('v_near_bound' in v_def) = 0 then
    return;
  end if;
  v_def := replace(v_def, $s$  v_like text;
  -- "Nearest" lists look only as far as the v_near_k-th nearest card (speed audit 2026-12-16).
  v_near_bound double precision;
  v_near_k integer := 1500;$s$, '  v_like text;');
  -- The loop head and the bound lookup, up to the statement they wrap.
  v_start := position('  <<near_retry>>' in v_def);
  v_end := position('  with name_hit_venues as materialized (' in v_def);
  if v_start = 0 or v_end <= v_start then
    raise exception 'catalog_raw_dishes_page: speed patch head not found';
  end if;
  v_def := left(v_def, v_start - 1) || substr(v_def, v_end);
  v_def := replace(v_def, $s$
      and (v_near_bound is null or st_dwithin(c.listing_location, st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography, v_near_bound))$s$, '');
  v_def := replace(v_def, $s$
  -- 100 or more matches inside the bound: the page, its cursor and the capped count are exact.
  exit near_retry when v_near_bound is null or coalesce(v_match_count, 0) >= 100;
  v_near_k := case when v_near_k < 15000 then v_near_k * 10 end;
  end loop near_retry;$s$, '');
  if position('v_near' in v_def) > 0 then
    raise exception 'catalog_raw_dishes_page: speed patch only partly removed';
  end if;
  execute v_def;
end;
$patch$;

create index if not exists catalog_raw_dish_cards_release_quality_idx
  on public.catalog_raw_dish_cards (release_id, rating desc, review_count desc, id);
create index if not exists catalog_raw_venue_cards_release_quality_idx
  on public.catalog_raw_venue_cards (release_id, quality_rating desc, quality_review_count desc, name, id);
drop index if exists public.catalog_raw_dish_cards_release_location_gist;
drop index if exists public.catalog_raw_venue_cards_release_location_gist;

notify pgrst, 'reload schema';
