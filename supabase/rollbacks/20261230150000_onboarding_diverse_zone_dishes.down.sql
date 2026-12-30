-- Rollback 20261230150000_onboarding_diverse_zone_dishes.sql: restore 20261128123000 definition.

create or replace function app_private.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
  with candidates as (
    select d.id, d.name, d.venue_id, v.name as venue_name, d.building_id, b.name as building_name,
      d.price, d.price_range, c.dietary_flags, coalesce(v.latitude, b.latitude) as latitude,
      coalesce(v.longitude, b.longitude) as longitude, z.sort_order,
      coalesce(photo.primary_url, media.url) as image_url,
      row_number() over (partition by d.building_id order by d.review_count desc, d.id) as place_rank,
      dv.sweet, dv.spicy, dv.sour, dv.salty, dv.rich, dv.aromatic
    from public.launch_zone_places z
    join public.buildings b on b.id = z.building_id
    join public.dishes d on d.building_id = b.id
    join public.venues v on v.id = d.venue_id
    join public.catalog_raw_dish_cards c on c.id = d.id and c.building_id = z.building_id
    join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
    left join public.dish_taste_vectors dv on dv.dish_id = d.id
    cross join lateral (
      select public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as primary_url
    ) photo
    left join lateral (
      select public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) as url
      from public.dish_images di
      where di.dish_id = d.id and photo.primary_url is null
        and public.catalog_display_image_url(di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url) is not null
      order by di.sort_order, di.id
      limit 1
    ) media on true
    where d.archived_at is null and not d.merchant_draft
      and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
      and public.catalog_menu_is_displayable(d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url)
      and coalesce(photo.primary_url, media.url) is not null
    order by place_rank, z.sort_order, d.id
    limit 72
  )
  select coalesce(jsonb_agg(to_jsonb(candidates) - 'sort_order' - 'place_rank'
    order by place_rank, sort_order, id), '[]'::jsonb)
  from candidates;
$$;

notify pgrst, 'reload schema';
