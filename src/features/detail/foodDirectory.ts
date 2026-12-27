import { isOpenFromHours } from "@/features/discover/homeStalls";
import type { VenueSummary } from "@/types/domain";

export type DirectorySortMode = "popular" | "highest_rated" | "most_reviewed" | "az";

const CLUSTER_OPERATOR_RE =
  /^(kopitiam|koufu|cookhouse by koufu|food republic|food junction|cantine|food opera|banquet|bagus|kimly coffeeshop|s-11|s11|broadway eating house|happy hawkers|ntuc foodfare|foodfare|hawkers street|the food court|foodclique|foodgle|foodhub|food hub|rasapura masters|malaysia boleh|timbre\+|satay by the bay)(\s|@|$)/i;

const CLUSTER_SUFFIX_RE =
  /\b(food directory|food court|food centre|hawker centre|coffeeshop|coffee shop|eating house|food hall|food loft|food pavilion|makan place|food village)\b/i;

/**
 * Returns true when a venue row represents a multi-stall Food Directory / Food Court / Coffeeshop
 * container rather than an individual food stall with its own menu.
 */
export function isFoodDirectoryVenue(
  venue: Pick<VenueSummary, "name" | "cuisineTags" | "buildingType"> | null | undefined,
  dishCount = 0,
): boolean {
  if (!venue) return false;
  const name = venue.name.trim();
  const normalizedTags = (venue.cuisineTags ?? []).map((tag) => tag.trim().toLowerCase());
  if (name.toLowerCase().includes("food directory") || normalizedTags.includes("food_directory")) {
    return true;
  }
  // Never suppress an individual stall that already has its own dish menu.
  if (dishCount > 0) return false;

  if (CLUSTER_OPERATOR_RE.test(name)) return true;
  if (CLUSTER_SUFFIX_RE.test(name)) {
    // Exclude clearly individual stalls named after a location like "Encik Tan - Food Court" or
    // "Good Taste Mala (500 TYP Koufu)" by checking that it doesn't contain parenthetical stall modifiers
    // or hyphenated stall sub-names unless the base itself is a cluster suffix.
    if (name.includes(" - ") || name.includes("(")) return false;
    return true;
  }
  return false;
}

/** Filters out the current directory container itself and other container-only directory rows. */
export function filterDirectoryStalls(
  stalls: readonly VenueSummary[],
  currentVenueId: string,
): VenueSummary[] {
  return stalls.filter((stall) => {
    if (stall.id === currentVenueId) return false;
    if (isFoodDirectoryVenue(stall, stall.topDishId ? 1 : 0)) return false;
    return true;
  });
}

export function directoryPopularityScore(stall: VenueSummary): number {
  const rating = stall.googleRating ?? 0;
  const reviews = Math.max(0, stall.googleReviewCount ?? 0);
  const ratingScore = rating > 0 ? rating * Math.log10(reviews + 10) : 0;
  const savedBoost = Math.min(3, (stall.savedCount ?? 0) * 0.15);
  const openBoost = isOpenFromHours(stall) ? 1.2 : 0;
  const mediaBoost = (stall.logoUrl ? 0.8 : 0) + (stall.imageUrl ? 0.5 : 0);
  const menuBoost = stall.topDishId ? 0.9 : 0;
  return ratingScore + savedBoost + openBoost + mediaBoost + menuBoost;
}

export function sortDirectoryStalls(
  stalls: readonly VenueSummary[],
  mode: DirectorySortMode,
): VenueSummary[] {
  const copy = [...stalls];
  if (mode === "az") {
    return copy.sort((a, b) => a.name.localeCompare(b.name));
  }
  if (mode === "highest_rated") {
    return copy.sort((a, b) => {
      const ra = a.googleRating ?? -1;
      const rb = b.googleRating ?? -1;
      if (rb !== ra) return rb - ra;
      const ca = a.googleReviewCount ?? 0;
      const cb = b.googleReviewCount ?? 0;
      if (cb !== ca) return cb - ca;
      return a.name.localeCompare(b.name);
    });
  }
  if (mode === "most_reviewed") {
    return copy.sort((a, b) => {
      const ca = a.googleReviewCount ?? -1;
      const cb = b.googleReviewCount ?? -1;
      if (cb !== ca) return cb - ca;
      const ra = a.googleRating ?? 0;
      const rb = b.googleRating ?? 0;
      if (rb !== ra) return rb - ra;
      return a.name.localeCompare(b.name);
    });
  }
  const scores = new Map(copy.map((stall) => [stall.id, directoryPopularityScore(stall)]));
  return copy.sort((a, b) => {
    const diff = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
    if (Math.abs(diff) > 1e-6) return diff;
    return a.name.localeCompare(b.name);
  });
}

export function extractDirectoryCuisines(stalls: readonly VenueSummary[], limit = 8): string[] {
  const counts = new Map<string, number>();
  for (const stall of stalls) {
    for (const raw of stall.cuisineTags ?? []) {
      const tag = raw.trim();
      if (!tag || tag.toLowerCase() === "food_directory") continue;
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0].localeCompare(b[0])))
    .slice(0, limit)
    .map(([tag]) => tag);
}
