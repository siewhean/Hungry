-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/stall_header_dietary_tags.sql
-- The stall page shows a Halal tag for halal stalls. get_stall_header now also returns the stall's
-- own dietary tags (venues.dietary_tags, e.g. 'halal' for MUIS certified stalls), so the app no longer
-- has to guess from the dishes. The new column comes last, so older app builds keep working.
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
  longitude double precision,
  dietary_tags text[]
)
language sql
volatile
security invoker
set search_path = pg_catalog, public
as $$
  select s.*, coalesce(v.dietary_tags, '{}'::text[])
  from public.get_venue_summaries(array[p_venue_id]) s
  left join public.venues v on v.id = s.venue_id
  where not exists (
    select 1 from app_private.catalog_excluded_venues e where e.venue_id = s.venue_id
  );
$$;

revoke all on function public.get_stall_header(text) from public, anon, authenticated;
grant execute on function public.get_stall_header(text) to anon, authenticated, service_role;
