-- smoke: supabase/smoke/brand_official_media_rights.sql
-- no-rehearsal: approved by the repo owner on 2026-12-16. scripts/db still treat the old hosted copy (frluxwpqqyomiqmjzavd) as production, but live is now the self-hosted server, so staging cannot be caught up and the rehearsal stops before this file. Tested instead on a local Postgres 16: up, smoke, down, up again.
-- No dish or stall photo shows in the app: every photo is media_rights_status 'unverified', and
-- catalog_display_image_url only passes merchant_owned, operator_owned, user_submitted,
-- permitted_api and licensed. Most chain photos came from the brand's own website, which is none
-- of those. This adds an honest status for them, 'brand_official' (published by the brand on its
-- own site, no licence on record), and lets the display rule show it. Delivery-app photos (Grab,
-- foodpanda, Deliveroo) stay hidden unless 'licensed', and Unsplash stays hidden, as before.
--
-- Nothing is marked brand_official here. The rows are marked by a separate, reviewed data step
-- (image host is the brand's own site and the dish's stall is that brand), then the catalog is
-- republished so the card triggers from 20261021150100 pick the photos up.
set local lock_timeout = '5s';

alter table public.dishes drop constraint if exists dishes_media_rights_status_check;
alter table public.dishes add constraint dishes_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official', 'rejected')) not valid;
alter table public.dishes validate constraint dishes_media_rights_status_check;

alter table public.venues drop constraint if exists venues_media_rights_status_check;
alter table public.venues add constraint venues_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official', 'rejected')) not valid;
alter table public.venues validate constraint venues_media_rights_status_check;

alter table public.dish_images drop constraint if exists dish_images_media_rights_status_check;
alter table public.dish_images add constraint dish_images_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official', 'rejected')) not valid;
alter table public.dish_images validate constraint dish_images_media_rights_status_check;

alter table public.buildings drop constraint if exists buildings_media_rights_status_check;
alter table public.buildings add constraint buildings_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official', 'rejected')) not valid;
alter table public.buildings validate constraint buildings_media_rights_status_check;

create or replace function public.catalog_display_image_url(
  p_url text,
  p_approved boolean,
  p_rights_status text,
  p_source_url text default null
)
returns text
language sql
immutable
set search_path = public, pg_catalog
as $$
  select case
    when nullif(trim(coalesce(p_url, '')), '') is null then null
    when coalesce(p_approved, false) = false then null
    when coalesce(p_rights_status, 'unverified') not in ('merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official') then null
    when lower(p_url) like '%images.unsplash.com%' then null
    when public.catalog_url_is_delivery_app(concat_ws(' ', p_url, p_source_url))
      and coalesce(p_rights_status, 'unverified') <> 'licensed' then null
    else trim(p_url)
  end;
$$;
