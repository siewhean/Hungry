-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/search_unit_and_halal_scope.sql
-- Preserve the deployed raw search signatures, indexed text arms, grants and cursor format.
-- A pasted stall unit becomes an exact indexed scope rather than fuzzy name tokens.
-- The Halal count uses the same text/location/diet/price scope and excludes confirmed non-Halal rows.
create function app_private.catalog_search_unit_pattern() returns text
language sql immutable parallel safe
set search_path = ''
as $$ select '(?:^|[[:space:]])(#[[:space:]]*[0-9]{1,2}[[:space:]]*[-–][[:space:]]*[0-9]{1,3}[A-Za-z]?)(?=[[:space:]]|$)'::text $$;

create function app_private.catalog_search_unit(p_value text) returns text
language sql immutable strict parallel safe
set search_path = ''
as $$
  select (parts)[1]::integer::text || '-' || (parts)[2]::integer::text || upper((parts)[3])
  from regexp_match(trim(p_value), '^#?[[:space:]]*([0-9]{1,2})[[:space:]]*[-–][[:space:]]*([0-9]{1,3})([A-Za-z]?)$') parts
$$;

revoke all on function app_private.catalog_search_unit_pattern() from public, anon, authenticated;
revoke all on function app_private.catalog_search_unit(text) from public, anon, authenticated;
create index catalog_raw_venue_cards_search_unit_idx
  on public.catalog_raw_venue_cards (release_id, app_private.catalog_search_unit(unit_number));

do $patch$
declare
  v_dishes regprocedure := 'public.catalog_raw_dishes_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text,text[],text[],text)'::regprocedure;
  v_stalls regprocedure := 'public.catalog_raw_venues_page(text,double precision,double precision,integer,text[],text[],numeric,boolean,text,text,uuid,integer,text[],text[],text)'::regprocedure;
  v_target regprocedure;
  v_definition text;
  v_old text;
  v_new text;
begin
  foreach v_target in array array[v_dishes, v_stalls] loop
    v_definition := pg_get_functiondef(v_target);
    for v_old, v_new in
      select old_fragment, new_fragment from (values
        (0, 'both', $old$  v_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);$old$, $new$  v_raw_query text := left(nullif(trim(coalesce(p_query, '')), ''), 80);
  v_unit text := app_private.catalog_search_unit(substring(v_raw_query from app_private.catalog_search_unit_pattern()));
  v_query text := case when v_unit is null then v_raw_query
    else nullif(trim(regexp_replace(v_raw_query, app_private.catalog_search_unit_pattern(), ' ', 'i')), '') end;$new$),
        (1, 'both', $old$coalesce(lower(v_query), ''), coalesce(p_lat::text$old$, $new$coalesce(lower(v_raw_query), ''), coalesce(p_lat::text$new$),
        (2, 'dishes', $old$  v_like text;$old$, $new$  v_like text;
  v_halal_filter boolean := 'halal' = any(coalesce(p_dietary_flags, '{}'));
  v_halal_unknown integer;$new$),
        (3, 'dishes', $old$      and (p_building_id is null or c.building_id = p_building_id)$old$, $new$      and (p_building_id is null or c.building_id = p_building_id)
      and (v_unit is null or c.venue_id in (
        select unit_stall.id from public.catalog_raw_venue_cards unit_stall
        where unit_stall.release_id = v_release
          and app_private.catalog_search_unit(unit_stall.unit_number) = v_unit
      ))$new$),
        (4, 'dishes', $old$      and (cardinality(coalesce(p_dietary_flags, '{}')) = 0 or c.dietary_flags @> p_dietary_flags)$old$, $new$      and c.dietary_flags @> array_remove(coalesce(p_dietary_flags, '{}'), 'halal')$new$),
        (5, 'dishes', $old$    select c.*, coalesce(st_distance$old$, $new$    select c.*,
      case d.dietary_status->'flags'->>'halal'
        when 'yes' then true
        when 'no' then false
        else c.dietary_flags @> array['halal']::text[]
      end is true as search_halal_confirmed,
      (c.dietary_flags @> array['halal']::text[] or d.dietary_status->'flags'->>'halal' in ('yes', 'no')) is not true as search_halal_unknown,
      coalesce(st_distance$new$),
        (6, 'dishes', $old$    left join name_hit_venues nh on nh.venue_id = c.venue_id$old$, $new$    left join name_hit_venues nh on nh.venue_id = c.venue_id
    left join public.dishes d on v_halal_filter and d.id = c.id$new$),
        (7, 'dishes', $old$    where v_cursor is null
      or (p_sort = 'nearby'$old$, $new$    where (not v_halal_filter or c.search_halal_confirmed) and (v_cursor is null
      or (p_sort = 'nearby'$new$),
        (8, 'dishes', $old$      ))
    order by
      case when p_sort = 'nearby' then c.computed_distance end asc,$old$, $new$      )))
    order by
      case when p_sort = 'nearby' then c.computed_distance end asc,$new$),
        (9, 'dishes', $old$(to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score')$old$, $new$(to_jsonb(visible) - 'listing_location' - 'computed_distance' - 'relevance' - 'price_key' - 'quality_score' - 'search_halal_confirmed' - 'search_halal_unknown')$new$),
        (10, 'dishes', $old$    (select count(*)::integer from (select 1 from candidates limit 100) capped)
  into v_items, v_count, v_next, v_match_count$old$, $new$    (select count(*)::integer from (
      select 1 from candidates where not v_halal_filter or search_halal_confirmed limit 100
    ) capped),
    (select count(*)::integer from candidates where v_halal_filter and search_halal_unknown)
  into v_items, v_count, v_next, v_match_count, v_halal_unknown$new$),
        (11, 'dishes', $old$'match_count', v_match_count, 'totals', v_totals);$old$, $new$'match_count', v_match_count, 'totals', v_totals,
    'halal_unconfirmed_count', case when v_halal_filter then v_halal_unknown end);$new$),
        (12, 'dishes', $old$and v_limit = 3 and p_sort = 'quality' then$old$, $new$and v_unit is null and v_limit = 3 and p_sort = 'quality' then$new$),
        (13, 'stalls', $old$      and (p_building_id is null or c.building_id = p_building_id)$old$, $new$      and (p_building_id is null or c.building_id = p_building_id)
      and (v_unit is null or app_private.catalog_search_unit(c.unit_number) = v_unit)$new$)
      ) fragments(position, scope, old_fragment, new_fragment)
      where scope = 'both' or scope = case when v_target = v_dishes then 'dishes' else 'stalls' end
      order by position
    loop
      if (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old) <> 1 then
        raise exception '%: search scope patch fragment missing or duplicated: %', v_target, left(v_old, 80);
      end if;
      v_definition := replace(v_definition, v_old, v_new);
    end loop;
    execute v_definition;
  end loop;
end;
$patch$;

notify pgrst, 'reload schema';
