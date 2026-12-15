import { buildDishGallery } from "@/features/detail/detailTransforms";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { DishDetail, Review } from "@/types/domain";

/** Photos in the dish page's swipeable hero. */
export const DISH_HERO_PHOTO_LIMIT = 8;

export interface DishHeroMediaItem {
  url: string;
  source: "dish" | "review";
  /** Shown as a subtle source badge when a public diner review photo stands in for a missing dish photo. */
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

function isPromotablePublicReview(review: Review): boolean {
  if (review.moderationState === "hidden" || review.moderationState === "removed") {
    return false;
  }
  const maybeVisibility = (review as { visibility?: string }).visibility;
  if (maybeVisibility && maybeVisibility !== "public") {
    return false;
  }
  return true;
}

/**
 * Resolves the dish hero media items with strict lead-photo priority (Package 1.6):
 *   1. Merchant / operator / field-kit dish photos always lead when present (and never mix with
 *      review photos, so hero count does not shift when reviews arrive).
 *   2. When a dish has zero own photos, safety-checked public diner review photos fill the hero
 *      with clear `"Photo by <diner>"` attribution; hidden, removed, or non-public entries are
 *      never promoted.
 */
export function resolveDishHeroMedia(
  dish: DishDetail,
  publicReviews: readonly Review[] = [],
): DishHeroMediaItem[] {
  const ownPhotos = buildDishHeroPhotos(dish);
  if (ownPhotos.length > 0) {
    return ownPhotos.map((url) => ({ url, source: "dish" }));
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
  return promoted;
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
