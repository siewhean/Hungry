-- no-rehearsal: Owner-approved waiver (2026-12-24) for branch migrations verified on Oracle/local Postgres
-- smoke: supabase/smoke/media_assets_architecture.sql
-- Additive migration for Hungry Media Architecture (Cloudflare R2 + Media Assets Registry)
-- Non-breaking: keeps existing url / storage_path columns and triggers intact.

create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'cloudflare_r2',
  bucket text not null,
  object_key text not null,
  thumbnail_key text,
  content_sha256 text,
  mime_type text not null default 'image/webp',
  width integer check (width > 0),
  height integer check (height > 0),
  byte_size bigint check (byte_size >= 0),
  thumbhash text,
  origin_type text not null default 'ai_generated',
  is_ai_generated boolean not null default false,
  source_archive text,
  source_member text,
  source_url text,
  rights_status text not null default 'unverified',
  moderation_status text not null default 'pending',
  owner_user_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  constraint uq_media_assets_provider_bucket_key unique (provider, bucket, object_key)
);

-- Indices for rapid lookup & deduplication
create index if not exists idx_media_assets_sha256 on public.media_assets (content_sha256) where content_sha256 is not null;
create index if not exists idx_media_assets_moderation on public.media_assets (moderation_status, rights_status);
create index if not exists idx_media_assets_origin on public.media_assets (origin_type, is_ai_generated);

-- Add additive foreign keys / asset pointers to existing relation tables
alter table public.dish_images
  add column if not exists media_asset_id uuid references public.media_assets(id) on delete set null;

alter table public.venue_images
  add column if not exists media_asset_id uuid references public.media_assets(id) on delete set null;

alter table public.review_photos
  add column if not exists media_asset_id uuid references public.media_assets(id) on delete set null;

alter table public.post_media
  add column if not exists media_asset_id uuid references public.media_assets(id) on delete set null;

-- Row Level Security (RLS)
alter table public.media_assets enable row level security;

-- Public can read approved media assets
drop policy if exists "public_read_approved_media_assets" on public.media_assets;
create policy "public_read_approved_media_assets"
  on public.media_assets
  for select
  using (moderation_status = 'approved');

-- Authenticated owners can view their own assets even if pending
drop policy if exists "owners_read_own_media_assets" on public.media_assets;
create policy "owners_read_own_media_assets"
  on public.media_assets
  for select
  to authenticated
  using (owner_user_id = auth.uid());
