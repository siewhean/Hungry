-- down-loses-data: removes Phase 5 nullable image quality and perceptual hash metadata columns
drop index if exists public.idx_dishes_featured_quality_by_venue;

alter table public.dish_images
  drop constraint if exists dish_images_image_quality_score_check,
  drop column if exists quality_scored_at,
  drop column if exists quality_flags,
  drop column if exists perceptual_hash,
  drop column if exists hero_eligible,
  drop column if exists image_quality_score,
  drop column if exists image_height,
  drop column if exists image_width;

alter table public.dishes
  drop constraint if exists dishes_image_quality_score_check,
  drop column if exists quality_scored_at,
  drop column if exists quality_flags,
  drop column if exists perceptual_hash,
  drop column if exists hero_eligible,
  drop column if exists image_quality_score,
  drop column if exists image_height,
  drop column if exists image_width;
