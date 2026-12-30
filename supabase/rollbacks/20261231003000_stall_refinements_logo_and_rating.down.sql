set local lock_timeout = '2s';

create or replace function public.get_stall_refinements(p_venue_id text)
returns table (
  neighbors jsonb,
  start_here jsonb,
  sold_out_until timestamptz,
  cleaning_until timestamptz
)
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  with target as materialized (
    select v.id, v.building_id, v.floor
    from public.venues v
    where v.id = p_venue_id
      and not exists (
        select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
      )
  ),
  candidates as materialized (
    select v.id, v.name, v.unit_number, v.floor
    from target t
    join public.venues v on v.building_id = t.building_id and v.id <> t.id
    where not exists (
      select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id
    )
  ),
  covered as (
    select c.*, count(d.id) as dish_count
    from candidates c
    join public.dishes d on d.venue_id = c.id
      and d.archived_at is null
      and not d.merchant_draft
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
    group by c.id, c.name, c.unit_number, c.floor
    order by dish_count desc, c.name, c.id
    limit 4
  ),
  nearby as (
    select c.*, case when c.floor = t.floor then 0 else 1 end as floor_rank
    from candidates c
    cross join target t
    order by floor_rank, c.unit_number, c.name, c.id
    limit 6
  ),
  singapore_day as (
    select date_trunc('day', now() at time zone 'Asia/Singapore') as start_local
  )
  select
    coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'unit_number', n.unit_number)
                       order by n.floor_rank, n.unit_number, n.name, n.id)
      from nearby n
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'unit_number', c.unit_number)
                       order by c.dish_count desc, c.name, c.id)
      from covered c
    ), '[]'::jsonb),
    (
      select (sg.start_local + interval '1 day') at time zone 'Asia/Singapore'
      where (
        select count(distinct correction.reporter_id)
        from public.catalog_corrections correction
        where correction.venue_id = t.id
          and correction.kind = 'sold_out'
          and correction.dish_id is null
          and correction.status <> 'dismissed'
          and correction.created_at >= sg.start_local at time zone 'Asia/Singapore'
          and correction.created_at <= now()
      ) >= 2
    ),
    (
      select max(closure.ends_at)
      from app_private.verified_building_cleaning_closures closure
      where closure.building_id = t.building_id
        and closure.verified_at <= now()
        and closure.starts_at <= now()
        and closure.ends_at > now()
    )
  from target t cross join singapore_day sg;
$$;

revoke all on function public.get_stall_refinements(text) from public, anon, authenticated;
grant execute on function public.get_stall_refinements(text) to anon, authenticated, service_role;
