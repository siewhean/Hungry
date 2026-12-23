-- down-loses-data: removes additive media_asset_id columns and public.media_assets table created by 20261123130000
alter table public.post_media drop column if exists media_asset_id;
alter table public.review_photos drop column if exists media_asset_id;
alter table public.venue_images drop column if exists media_asset_id;
alter table public.dish_images drop column if exists media_asset_id;

drop table if exists public.media_assets;
