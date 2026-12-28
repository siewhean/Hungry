import type { ReviewFeedSort } from "@/lib/services/types";
import type { Review } from "@/types/domain";

/** The sorts the Reviews page offers; a dish's reviews also have highest and lowest. */
export type ReviewPageSort = Extract<ReviewFeedSort, "newest" | "liked" | "nearest">;

export const REVIEW_PAGE_SORTS: readonly { id: ReviewPageSort; label: string }[] = [
  { id: "newest", label: "Newest" },
  { id: "liked", label: "Most liked" },
  { id: "nearest", label: "Nearest" },
];

export function reviewSortLabel(sort: ReviewPageSort): string {
  return REVIEW_PAGE_SORTS.find((option) => option.id === sort)?.label ?? "Newest";
}

const time = (review: Pick<Review, "createdAt">) => Date.parse(review.createdAt) || 0;

/**
 * A sorted copy, in the order the server uses: ties fall back to newest first, then id. An
 * unrated review is last by stars, and one with no known distance is last by distance.
 */
export function sortReviewItems<
  T extends { review: Pick<Review, "id" | "createdAt" | "helpfulCount" | "rating"> },
>(
  items: readonly T[],
  sort: ReviewFeedSort,
  distanceMetersOf?: (item: T) => number | undefined,
): T[] {
  const byNewest = (a: T, b: T) =>
    time(b.review) - time(a.review) ||
    (b.review.id < a.review.id ? -1 : b.review.id > a.review.id ? 1 : 0);
  const lowest = (item: T) => (item.review.rating > 0 ? item.review.rating : Infinity);
  const far = (item: T) => distanceMetersOf?.(item) ?? Infinity;
  // Infinity - Infinity is not a number, so equal values are asked for first.
  const ascending = (value: (item: T) => number) => (a: T, b: T) =>
    value(a) === value(b) ? byNewest(a, b) : value(a) - value(b);
  const compare: Record<ReviewFeedSort, (a: T, b: T) => number> = {
    newest: byNewest,
    liked: (a, b) => (b.review.helpfulCount ?? 0) - (a.review.helpfulCount ?? 0) || byNewest(a, b),
    nearest: ascending(far),
    highest: (a, b) => b.review.rating - a.review.rating || byNewest(a, b),
    lowest: ascending(lowest),
  };
  return [...items].sort(compare[sort]);
}
