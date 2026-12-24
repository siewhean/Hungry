-- Rollback for 20261224010000_allow_ai_illustrative_r2_and_brand_official.sql
-- Restores the prior live definition allowing brand_official but excluding ai_illustrative.

alter table public.dishes
  drop constraint if exists dishes_media_rights_status_check;

alter table public.dishes
  add constraint dishes_media_rights_status_check check (
    media_rights_status = any (array[
      'unverified'::text,
      'placeholder'::text,
      'merchant_owned'::text,
      'operator_owned'::text,
      'user_submitted'::text,
      'permitted_api'::text,
      'licensed'::text,
      'brand_official'::text,
      'rejected'::text
    ])
  );

alter table public.dish_images
  drop constraint if exists dish_images_media_rights_status_check;

alter table public.dish_images
  add constraint dish_images_media_rights_status_check check (
    media_rights_status = any (array[
      'unverified'::text,
      'placeholder'::text,
      'merchant_owned'::text,
      'operator_owned'::text,
      'user_submitted'::text,
      'permitted_api'::text,
      'licensed'::text,
      'brand_official'::text,
      'rejected'::text
    ])
  );

create or replace function public.catalog_display_image_url(
  p_url text,
  p_approved boolean,
  p_rights_status text,
  p_source_url text default null::text
)
returns text
language sql
immutable
set search_path to 'public', 'pg_catalog'
as $function$
  select case
    when nullif(trim(coalesce(p_url, '')), '') is null then null
    when coalesce(p_approved, false) = false then null
    when coalesce(p_rights_status, 'unverified') not in (
      'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official'
    ) then null
    when lower(p_url) like '%images.unsplash.com%' then null
    when public.catalog_url_is_delivery_app(concat_ws(' ', p_url, p_source_url))
      and coalesce(p_rights_status, 'unverified') <> 'licensed' then null
    else trim(p_url)
  end;
$function$;
