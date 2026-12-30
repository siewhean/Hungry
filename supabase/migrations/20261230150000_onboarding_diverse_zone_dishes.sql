-- no-rehearsal: Forward fix for onboarding dish variety (pending staging rehearsal & owner approval).
-- smoke: supabase/smoke/onboarding_diverse_zone_dishes.sql
-- Cap onboarding picks to at most 2 dishes per venue, exclude standalone drinks/sides/bundles,
-- and broaden across active launch-zone and Singapore venues so dietary filters have real variety.

create or replace function app_private.get_onboarding_zone_dishes()
returns jsonb
language sql
volatile
security definer
set search_path = pg_catalog, public, app_private
as $$
  with candidates as (
    select
      d.id,
      d.name,
      d.venue_id,
      v.name as venue_name,
      d.building_id,
      b.name as building_name,
      d.price,
      d.price_range,
      c.dietary_flags,
      coalesce(v.latitude, b.latitude) as latitude,
      coalesce(v.longitude, b.longitude) as longitude,
      coalesce(z.sort_order, 999) as zone_order,
      coalesce(photo.primary_url, media.url) as image_url,
      row_number() over (
        partition by d.venue_id
        order by
          (dv.dish_id is not null) desc,
          (coalesce(array_length(c.dietary_flags, 1), 0) > 0) desc,
          d.review_count desc,
          d.id
      ) as venue_rank,
      dv.sweet,
      dv.spicy,
      dv.sour,
      dv.salty,
      dv.rich,
      dv.aromatic
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    join public.buildings b on b.id = d.building_id
    join public.catalog_raw_dish_cards c on c.id = d.id
    join public.catalog_releases r on r.id = c.release_id and r.status = 'active'
    left join public.launch_zone_places z on z.building_id = d.building_id
    left join public.dish_taste_vectors dv on dv.dish_id = d.id
    cross join lateral (
      select public.catalog_display_image_url(
        d.image_url, d.media_approved_for_display, d.media_rights_status, d.media_source_url
      ) as primary_url
    ) photo
    left join lateral (
      select public.catalog_display_image_url(
        di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
      ) as url
      from public.dish_images di
      where di.dish_id = d.id
        and photo.primary_url is null
        and public.catalog_display_image_url(
          di.url, di.media_approved_for_display, di.media_rights_status, di.media_source_url
        ) is not null
      order by di.sort_order, di.id
      limit 1
    ) media on true
    where d.archived_at is null
      and not d.merchant_draft
      and not exists (select 1 from app_private.catalog_excluded_venues e where e.venue_id = v.id)
      and public.catalog_menu_is_displayable(
        d.menu_approved_for_display, d.menu_rights_status, d.menu_source_url
      )
      and coalesce(photo.primary_url, media.url) is not null
      and d.name !~* '(drinking water|mineral water|coca-?cola|sprite|pepsi|fanta|family set|party set|bundle for)'
  ),
  bounded as (
    select *
    from candidates
    where venue_rank <= 2
    order by zone_order, venue_rank, (sweet is not null) desc, id
    limit 72
  )
  select coalesce(
    jsonb_agg(
      to_jsonb(bounded) - 'zone_order' - 'venue_rank'
      order by zone_order, venue_rank, id
    ),
    '[]'::jsonb
  )
  from bounded;
$$;

notify pgrst, 'reload schema';
