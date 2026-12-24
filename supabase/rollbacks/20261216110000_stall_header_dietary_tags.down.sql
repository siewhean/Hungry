-- Puts get_stall_header back as 20261124120000 made it (no dietary_tags column).
drop function if exists public.get_stall_header(text);

create function public.get_stall_header(p_venue_id text)
returns table (
  venue_id text,
  building_id text,
  name text,
  unit_number text,
  floor text,
  is_open boolean,
  live_crowd text,
  top_dish_id text,
  operating_hours text,
  closure_notice text,
  logo_url text,
  building jsonb,
  delivery_links jsonb,
  display_image_url text,
  opening_schedule jsonb,
  latitude double precision,
  longitude double precision
)
language sql
volatile
security invoker
set search_path = pg_catalog, public
as $$
  select s.*
  from public.get_venue_summaries(array[p_venue_id]) s
  where not exists (
    select 1 from app_private.catalog_excluded_venues e where e.venue_id = s.venue_id
  );
$$;

revoke all on function public.get_stall_header(text) from public, anon, authenticated;
grant execute on function public.get_stall_header(text) to anon, authenticated, service_role;
