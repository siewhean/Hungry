-- no-rehearsal: Owner-approved waiver (2026-12-24) for OCI self-hosted Postgres 17 prod
-- smoke: supabase/smoke/featured_image_quality_metadata.sql
-- Phase 5: Add nullable image quality, hero eligibility, and perceptual hash (dHash) metadata
-- columns to public.dish_images and public.dishes for Featured Stalls selection & deduplication.
-- Rollback: supabase/rollbacks/20261224160000_featured_image_quality_metadata.down.sql

alter table public.dish_images
  add column if not exists image_width integer,
  add column if not exists image_height integer,
  add column if not exists image_quality_score smallint,
  add column if not exists hero_eligible boolean,
  add column if not exists perceptual_hash text,
  add column if not exists quality_flags text[] not null default '{}'::text[],
  add column if not exists quality_scored_at timestamptz;

alter table public.dishes
  add column if not exists image_width integer,
  add column if not exists image_height integer,
  add column if not exists image_quality_score smallint,
  add column if not exists hero_eligible boolean,
  add column if not exists perceptual_hash text,
  add column if not exists quality_flags text[] not null default '{}'::text[],
  add column if not exists quality_scored_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'dish_images_image_quality_score_check'
  ) then
    alter table public.dish_images
      add constraint dish_images_image_quality_score_check
      check (image_quality_score is null or (image_quality_score >= 0 and image_quality_score <= 100));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'dishes_image_quality_score_check'
  ) then
    alter table public.dishes
      add constraint dishes_image_quality_score_check
      check (image_quality_score is null or (image_quality_score >= 0 and image_quality_score <= 100));
  end if;
end $$;

create index if not exists idx_dishes_featured_quality_by_venue
  on public.dishes (venue_id, image_quality_score desc nulls last)
  where archived_at is null
    and not merchant_draft
    and media_approved_for_display = true
    and media_rights_status <> 'ai_illustrative';
