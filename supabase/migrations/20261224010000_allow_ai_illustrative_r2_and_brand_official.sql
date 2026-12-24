-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- Migration: Allow approved R2-hosted ai_illustrative assets and keep brand_official
-- Rollback: supabase/rollbacks/20261224010000_allow_ai_illustrative_r2_and_brand_official.down.sql
-- Smoke: supabase/smoke/allow_ai_illustrative_r2_and_brand_official.sql
--
-- Aligns public.catalog_display_image_url() with:
--   1. Live Oracle prod status 'brand_official' (already active on 138,646 dishes).
--   2. Approved 'ai_illustrative' assets ONLY when hosted on Hungry's Cloudflare R2
--      custom domain (media.usehungry.com) or legacy r2.dev buckets.
--   3. Continues blocking Unsplash, unapproved rows, and unlicensed delivery-app URLs.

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
      'ai_illustrative'::text,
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
      'ai_illustrative'::text,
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
    when coalesce(p_rights_status, 'unverified') = 'ai_illustrative' then
      case
        when lower(trim(p_url)) ~ '^https?://(media\.usehungry\.com|pub-c6bb7333dc094d33ac1c8769124ca867\.r2\.dev|pub-c1fce340eb504fc7a0d9a52d4b151a01\.r2\.dev)/'
          then trim(p_url)
        else null
      end
    when coalesce(p_rights_status, 'unverified') not in (
      'merchant_owned', 'operator_owned', 'user_submitted', 'permitted_api', 'licensed', 'brand_official'
    ) then null
    when lower(p_url) like '%images.unsplash.com%' then null
    when public.catalog_url_is_delivery_app(concat_ws(' ', p_url, p_source_url))
      and coalesce(p_rights_status, 'unverified') <> 'licensed' then null
    else trim(p_url)
  end;
$function$;
