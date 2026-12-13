import { Image } from "expo-image";

import { catalogProjectHost } from "@/lib/services/catalogReads";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import { safeAsyncStorage } from "@/store/persistStorage";

const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const SNAPSHOT_MAX_ITEMS = 40;
const PREFETCH_IMAGE_COUNT = 8;

interface StoredDiscoverSnapshot {
  key: string;
  savedAt: number;
  feed: DiscoveryLocationFeed;
}

let hydratedSnapshot: StoredDiscoverSnapshot | null = null;
let hydratingPromise: Promise<void> | null = null;

function snapshotStorageKey(): string | null {
  const host = catalogProjectHost();
  if (!host) return null;
  return `hungry:discover-snapshot:v1:${host}`;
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
  if (typeof Image?.prefetch !== "function") return;
  const urls: string[] = [];
  for (const { dish } of feed.results) {
    const uri = dish.imageUrl?.trim() || dish.gallery?.[0]?.trim();
    if (uri) {
      urls.push(uri);
      if (urls.length >= PREFETCH_IMAGE_COUNT) break;
    }
  }
  if (urls.length === 0) return;
  void Promise.resolve(Image.prefetch(urls)).catch(() => undefined);
}

export async function hydrateDiscoverSnapshot(): Promise<void> {
  if (hydratedSnapshot) return;
  const storageKey = snapshotStorageKey();
  if (!storageKey) return;
  if (hydratingPromise) return hydratingPromise;

  hydratingPromise = (async () => {
    try {
      const raw = await safeAsyncStorage.getItem(storageKey);
      if (!raw) return;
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
      hydratingPromise = null;
    }
  })();

  return hydratingPromise;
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
  if (feed.isFallback || feed.venues.length === 0) return;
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
}
