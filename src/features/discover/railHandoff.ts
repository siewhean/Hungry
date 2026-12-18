import type { DiscoverCollection } from "@/features/discover/bites";
import type { MealPeriod } from "@/features/discover/personalRails";
import type { CatalogPageRequest } from "@/lib/services/catalog";
import type { Bite } from "@/lib/services/types";

export interface RailHandoffSnapshot {
  key: string;
  collection: DiscoverCollection;
  mealPeriod?: Exclude<MealPeriod, "lateNight"> | "supper";
  title?: string;
  seedBites: Bite[];
  reasons: ReadonlyMap<string, string>;
  sessionSeed: number;
  endlessRequest: Omit<CatalogPageRequest, "cursor" | "limit"> | null;
}

const MAX_RAIL_HANDOFFS = 8;
const handoffStore = new Map<string, RailHandoffSnapshot>();
let handoffSequence = 0;

/**
 * Stores a bounded in-memory snapshot of the dishes currently rendered in a Home rail
 * so tapping "See more" opens QuickBitesScreen with the exact same dishes in the exact
 * same order before appending the rest of the category.
 */
export function saveRailHandoff(snapshot: Omit<RailHandoffSnapshot, "key">): string {
  handoffSequence += 1;
  const key = `rail-handoff-${handoffSequence}`;
  handoffStore.set(key, { ...snapshot, key });
  if (handoffStore.size > MAX_RAIL_HANDOFFS) {
    const oldestKey = handoffStore.keys().next().value;
    if (oldestKey !== undefined) {
      handoffStore.delete(oldestKey);
    }
  }
  return key;
}

export function getRailHandoff(key: string): RailHandoffSnapshot | undefined {
  return handoffStore.get(key);
}

export function clearRailHandoffs(): void {
  handoffStore.clear();
  handoffSequence = 0;
}
