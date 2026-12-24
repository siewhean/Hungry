import type { getDiscoverReadArgs } from "@/features/discover/discoverReadArgs";
import { catalogProjectHost } from "@/lib/services/catalogReads";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { safeAsyncStorage } from "@/store/persistStorage";

export const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const SNAPSHOT_MAX_ITEMS = 40;
const PREFETCH_IMAGE_COUNT = 8;

interface StoredDiscoverSnapshot {
  key: string;
  savedAt: number;
  feed: DiscoveryLocationFeed;
}

let hydratedSnapshot: StoredDiscoverSnapshot | null = null;
let hydratingPromise: Promise<void> | null = null;
/** Bumped by a clear, so a disk read already under way cannot bring the cleared copy back. */
let clearCount = 0;
let legacyRemovalStarted = false;

function snapshotStorageKey(): string | null {
  const host = catalogProjectHost();
  if (!host) return null;
  return `hungry:discover-snapshot:v2:${host}`;
}

/** Earlier app versions saved under v1. That copy is never read, only removed. */
function removeLegacySnapshot(): void {
  const host = catalogProjectHost();
  if (!host) return;
  legacyRemovalStarted = true;
  void Promise.resolve(safeAsyncStorage.removeItem(`hungry:discover-snapshot:v1:${host}`)).catch(
    () => undefined,
  );
}

/**
 * One account's saved results for one area. It names the account itself: the catalog request
 * scope counts sign-ins since launch, so it differs between launches and can repeat between
 * accounts.
 */
export function discoverSnapshotKey(args: ReturnType<typeof getDiscoverReadArgs>): string {
  const { useSessionStore } =
    require("@/store/useSessionStore") as typeof import("@/store/useSessionStore");
  return JSON.stringify([
    useSessionStore.getState().authenticatedUserId?.trim() || "guest",
    args.areaName ?? null,
    args.geoCellLatitude,
    args.geoCellLongitude,
    args.radiusMeters,
  ]);
}

function compactFeedForSnapshot(feed: DiscoveryLocationFeed): DiscoveryLocationFeed {
  const results = feed.results.slice(0, SNAPSHOT_MAX_ITEMS);
  const keptVenueIds = new Set(results.map((entry) => entry.dish.venueId));
  const venues = feed.venues
    .filter((venue) => keptVenueIds.has(venue.id))
    .slice(0, SNAPSHOT_MAX_ITEMS);
  return {
    venues: venues.length > 0 ? venues : feed.venues.slice(0, SNAPSHOT_MAX_ITEMS),
    results,
    isFallback: false,
    needsEnrichment: feed.needsEnrichment,
  };
}

export function prefetchFeedDishImages(feed: DiscoveryLocationFeed): void {
  const urls: string[] = [];
  for (const { dish } of feed.results) {
    const uri = dish.imageUrl?.trim() || dish.gallery?.[0]?.trim();
    if (uri) {
      urls.push(uri);
      if (urls.length >= PREFETCH_IMAGE_COUNT) break;
    }
  }
  if (urls.length === 0) return;
  void import("expo-image").then(({ Image }) => Image?.prefetch?.(urls)).catch(() => undefined);
}

export async function hydrateDiscoverSnapshot(): Promise<void> {
  if (!legacyRemovalStarted) removeLegacySnapshot();
  if (hydratedSnapshot) return;
  const storageKey = snapshotStorageKey();
  if (!storageKey) return;
  if (hydratingPromise) return hydratingPromise;

  const startedAt = clearCount;
  const reading = (async () => {
    try {
      const raw = await safeAsyncStorage.getItem(storageKey);
      // Cleared, or a live answer was saved, while the disk was being read.
      if (!raw || startedAt !== clearCount || hydratedSnapshot) return;
      const parsed = JSON.parse(raw) as StoredDiscoverSnapshot | null;
      if (
        !parsed ||
        typeof parsed.key !== "string" ||
        typeof parsed.savedAt !== "number" ||
        !parsed.feed?.venues?.length
      ) {
        return;
      }
      if (Date.now() - parsed.savedAt > SNAPSHOT_MAX_AGE_MS) return;
      hydratedSnapshot = parsed;
      prefetchFeedDishImages(parsed.feed);
    } catch {
      // Ignore corrupt or unavailable disk snapshots.
    } finally {
      if (startedAt === clearCount) hydratingPromise = null;
    }
  })();
  hydratingPromise = reading;

  return reading;
}

export function peekHydratedDiscoverSnapshot(
  key: string,
  now = Date.now(),
): { feed: DiscoveryLocationFeed; savedAt: number } | undefined {
  if (!hydratedSnapshot || hydratedSnapshot.key !== key) return undefined;
  if (now - hydratedSnapshot.savedAt > SNAPSHOT_MAX_AGE_MS) return undefined;
  return { feed: hydratedSnapshot.feed, savedAt: hydratedSnapshot.savedAt };
}

export function saveDiscoverSnapshot(key: string, feed: DiscoveryLocationFeed): void {
  if (feed.isFallback) return;
  if (feed.venues.length === 0) {
    // The live answer for this area is now empty: the older copy must not come back.
    if (hydratedSnapshot?.key === key) clearDiscoverSnapshotCache();
    return;
  }
  const storageKey = snapshotStorageKey();
  if (!storageKey) return;
  const compact = compactFeedForSnapshot(feed);
  const snapshot: StoredDiscoverSnapshot = {
    key,
    savedAt: Date.now(),
    feed: compact,
  };
  hydratedSnapshot = snapshot;
  void Promise.resolve(safeAsyncStorage.setItem(storageKey, JSON.stringify(snapshot))).catch(
    () => undefined,
  );
}

export function clearDiscoverSnapshotCache(): void {
  hydratedSnapshot = null;
  hydratingPromise = null;
  clearCount += 1;
  removeLegacySnapshot();
  const storageKey = snapshotStorageKey();
  if (!storageKey) return;
  void Promise.resolve(safeAsyncStorage.removeItem(storageKey)).catch(() => undefined);
}
