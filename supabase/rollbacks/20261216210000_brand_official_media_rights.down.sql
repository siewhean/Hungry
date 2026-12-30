-- Undo 20261216210000_brand_official_media_rights. Any photo marked brand_official goes back to
-- 'unverified' and not approved (hidden, as before the data step), so the old checks hold again.
-- The data step keeps its own backup (app_private.photo_rights_backup_20261216) for a finer undo.
set local lock_timeout = '5s';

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
    when coalesce(p_rights_status, 'unverified') not in ('merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed') then null
    when lower(p_url) like '%images.unsplash.com%' then null
    when public.catalog_url_is_delivery_app(concat_ws(' ', p_url, p_source_url))
      and coalesce(p_rights_status, 'unverified') <> 'licensed' then null
    else trim(p_url)
  end;
$$;

update public.dishes set media_rights_status = 'unverified', media_approved_for_display = false where media_rights_status = 'brand_official';
update public.venues set media_rights_status = 'unverified', media_approved_for_display = false where media_rights_status = 'brand_official';
update public.dish_images set media_rights_status = 'unverified', media_approved_for_display = false where media_rights_status = 'brand_official';
update public.buildings set media_rights_status = 'unverified', media_approved_for_display = false where media_rights_status = 'brand_official';

alter table public.dishes drop constraint if exists dishes_media_rights_status_check;
alter table public.dishes add constraint dishes_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'rejected'));

alter table public.venues drop constraint if exists venues_media_rights_status_check;
alter table public.venues add constraint venues_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'rejected'));

alter table public.dish_images drop constraint if exists dish_images_media_rights_status_check;
alter table public.dish_images add constraint dish_images_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'rejected'));

alter table public.buildings drop constraint if exists buildings_media_rights_status_check;
alter table public.buildings add constraint buildings_media_rights_status_check
  check (media_rights_status in ('unverified', 'placeholder', 'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'rejected'));
