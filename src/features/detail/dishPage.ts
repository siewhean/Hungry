import { buildDishGallery } from "@/features/detail/detailTransforms";
import { isHungryAiDishAssetUrl, sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { DishDetail, Review } from "@/types/domain";

/** Photos in the dish page's swipeable hero. */
export const DISH_HERO_PHOTO_LIMIT = 8;

export interface DishHeroMediaItem {
  url: string;
  source: "dish" | "review";
  /** True when the photo is an approved AI-generated illustration hosted on R2. */
  isAiGenerated?: boolean;
  /** Shown as a subtle source badge when a public diner review photo or AI illustration is displayed. */
  attribution?: string;
}

/**
 * The dish's own first-party/merchant/operator photos, each once and only when it passes the
 * catalog image check.
 */
export function buildDishHeroPhotos(dish: DishDetail): string[] {
  const photos = buildDishGallery(dish)
    .map((url) => sanitizeCatalogImageUrl(url))
    .filter((url): url is string => Boolean(url));
  return Array.from(new Set(photos)).slice(0, DISH_HERO_PHOTO_LIMIT);
}

export function isPromotablePublicReview(review: {
  moderationState?: string;
  visibility?: string;
}): boolean {
  if (review.moderationState === "hidden" || review.moderationState === "removed") {
    return false;
  }
  if (review.visibility && review.visibility !== "public") {
    return false;
  }
  return true;
}

/**
 * Resolves the dish hero media items with strict lead-photo priority (Package 1.6):
 *   1. Real merchant / operator / brand-official / field-kit dish photos lead first.
 *   2. When a dish has zero real own photos, safety-checked public diner review photos fill the
 *      hero with clear `"Photo by <diner>"` attribution; hidden, removed, or non-public entries are
 *      never promoted.
 *   3. Approved AI-generated R2 dish assets (`catalog/dish-assets/`) act as the illustrative
 *      fallback with a subtle `"Illustration"` badge.
 */
export function resolveDishHeroMedia(
  dish: DishDetail,
  publicReviews: readonly Review[] = [],
): DishHeroMediaItem[] {
  const ownPhotos = buildDishHeroPhotos(dish);
  const realOwnPhotos = ownPhotos.filter((url) => !isHungryAiDishAssetUrl(url));
  const aiOwnPhotos = ownPhotos.filter((url) => isHungryAiDishAssetUrl(url));

  if (realOwnPhotos.length > 0) {
    return realOwnPhotos.map((url) => ({ url, source: "dish" }));
  }

  const promoted: DishHeroMediaItem[] = [];
  const seen = new Set<string>();
  for (const review of publicReviews) {
    if (!isPromotablePublicReview(review)) continue;
    const author = review.authorName?.trim();
    const attribution = author ? `Photo by ${author}` : "Diner review photo";
    for (const rawPhoto of review.photos ?? []) {
      const clean = sanitizeCatalogImageUrl(rawPhoto);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      promoted.push({ url: clean, source: "review", attribution });
      if (promoted.length >= DISH_HERO_PHOTO_LIMIT) {
        return promoted;
      }
    }
  }
  if (promoted.length > 0) {
    return promoted;
  }

  return aiOwnPhotos.map((url) => ({
    url,
    source: "dish",
    isAiGenerated: true,
    attribution: "Illustration",
  }));
}

/**
 * The page's reviews after one was reported or its author blocked: the reported review goes,
 * and so does every other review by an author who is now blocked.
 */
export function withoutRemovedReview(
  reviews: readonly Review[],
  removedId: string,
  blockedAuthorIds: ReadonlySet<string>,
): Review[] {
  return reviews.filter(
    (review) =>
      review.id !== removedId && !(review.authorId && blockedAuthorIds.has(review.authorId)),
  );
}
