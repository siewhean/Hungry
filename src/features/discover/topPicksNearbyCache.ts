import type { MealSlot } from "@/features/discover/mealTime";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import type { Coordinate, DietaryFlag } from "@/types/domain";

export const TOP_PICKS_CACHE_TTL_MS = 60_000;
/** Quantize GPS to ~25 m steps (0.00022 deg) so minor jitter does not spam the RPC. */
const TOP_PICKS_COORD_STEP = 4000;

type CachedTopPicks = {
  feed: DiscoveryLocationFeed;
  expiresAt: number;
};

export const topPicksCache = new Map<string, CachedTopPicks>();

export function clearTopPicksNearbyCache(): void {
  topPicksCache.clear();
}

export function topPicksRequestKey(params: {
  gps: Coordinate;
  slot: MealSlot;
  dietaryFlags: readonly DietaryFlag[];
  maxPrice?: number;
}): string {
  const lat = Math.round(params.gps.latitude * TOP_PICKS_COORD_STEP) / TOP_PICKS_COORD_STEP;
  const lng = Math.round(params.gps.longitude * TOP_PICKS_COORD_STEP) / TOP_PICKS_COORD_STEP;
  return JSON.stringify([
    lat,
    lng,
    params.slot,
    [...params.dietaryFlags].sort(),
    params.maxPrice ?? null,
  ]);
}

/** Keeps the newest twelve answers; the oldest makes room. */
export function storeTopPicks(key: string, entry: CachedTopPicks): void {
  topPicksCache.delete(key);
  if (topPicksCache.size >= 12) {
    const oldest = topPicksCache.keys().next().value;
    if (oldest !== undefined) topPicksCache.delete(oldest);
  }
  topPicksCache.set(key, entry);
}
