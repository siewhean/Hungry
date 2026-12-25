import {
  catalogProjectHost,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "@/lib/services/catalogReads";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedPage } from "@/lib/services/types";
import { safeAsyncStorage } from "@/store/persistStorage";

export const REVIEW_FEED_WARM_FIRST_PAGE_SIZE = 18;
const PREFETCH_THUMBNAIL_COUNT = 9;
const SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;

interface CachedReviewPage {
  scope: string;
  page: RecentReviewFeedPage;
  fetchedAt: number;
}

interface StoredReviewSnapshot {
  scope: string;
  savedAt: number;
  page: RecentReviewFeedPage;
}

interface InFlightReviewPage {
  scope: string;
  promise: Promise<RecentReviewFeedPage>;
}

let cachedPage: CachedReviewPage | null = null;
let inFlightPage: InFlightReviewPage | null = null;
let hydratingSnapshot: Promise<void> | null = null;
let feedCacheVersion = 0;
const listeners = new Set<() => void>();

export function getReviewFeedCacheVersion(): number {
  return feedCacheVersion;
}

export function invalidateReviewFeedCache(): void {
  feedCacheVersion += 1;
  cachedPage = null;
  inFlightPage = null;
  hydratingSnapshot = null;
  notifyListeners();
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeWarmReviewFeed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function currentSnapshotUserKey(): string {
  try {
    const { useSessionStore } =
      require("@/store/useSessionStore") as typeof import("@/store/useSessionStore");
    return useSessionStore.getState().authenticatedUserId?.trim() || "guest";
  } catch {
    return "guest";
  }
}

function snapshotStorageKey(userKey = currentSnapshotUserKey()): string | null {
  const host = catalogProjectHost();
  if (!host) return null;
  return `hungry:review-snapshot:v1:${host}:${userKey}`;
}

export function getCachedReviewFeedPage(
  scope = catalogRequestScope(),
): { page: RecentReviewFeedPage; fetchedAt: number } | null {
  if (!cachedPage || cachedPage.scope !== scope) return null;
  return { page: cachedPage.page, fetchedAt: cachedPage.fetchedAt };
}

export function setCachedReviewFeedPage(
  page: RecentReviewFeedPage,
  scope = catalogRequestScope(),
  options?: { fetchedAt?: number; persist?: boolean },
): void {
  const fetchedAt = options?.fetchedAt ?? Date.now();
  cachedPage = { scope, page, fetchedAt };
  notifyListeners();
  if (options?.persist !== false) {
    const storageKey = snapshotStorageKey();
    if (storageKey && page.entries.length > 0) {
      const snapshot: StoredReviewSnapshot = {
        scope,
        savedAt: fetchedAt,
        page: {
          ...page,
          entries: page.entries.slice(0, REVIEW_FEED_WARM_FIRST_PAGE_SIZE),
        },
      };
      void Promise.resolve(safeAsyncStorage.setItem(storageKey, JSON.stringify(snapshot))).catch(
        () => undefined,
      );
    }
  }
}

export function clearReviewFeedWarmCache(): void {
  cachedPage = null;
  inFlightPage = null;
  hydratingSnapshot = null;
  feedCacheVersion += 1;
  const host = catalogProjectHost();
  const scopedKey = snapshotStorageKey();
  const keys = [scopedKey, host ? `hungry:review-snapshot:v1:${host}` : null].filter(
    (k): k is string => Boolean(k),
  );
  for (const key of keys) {
    void Promise.resolve(safeAsyncStorage.removeItem(key)).catch(() => undefined);
  }
}

export async function hydrateReviewFeedSnapshot(scope = catalogRequestScope()): Promise<void> {
  if (getCachedReviewFeedPage(scope)) return;
  const storageKey = snapshotStorageKey();
  if (!storageKey) return;
  if (hydratingSnapshot) return hydratingSnapshot;

  hydratingSnapshot = (async () => {
    try {
      const raw = await safeAsyncStorage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as StoredReviewSnapshot | null;
      if (!parsed || parsed.scope !== scope || !parsed.page?.entries?.length) return;
      if (Date.now() - parsed.savedAt > SNAPSHOT_MAX_AGE_MS) return;
      if (getCachedReviewFeedPage(scope)) return;
      // fetchedAt: 0 renders the cached grid immediately while still triggering a background refresh.
      setCachedReviewFeedPage(parsed.page, scope, { fetchedAt: 0, persist: false });
      prefetchLeadingThumbnails(parsed.page);
    } catch {
      // Ignore corrupt or unavailable disk snapshots.
    } finally {
      hydratingSnapshot = null;
    }
  })();

  return hydratingSnapshot;
}

function prefetchLeadingThumbnails(page: RecentReviewFeedPage): void {
  const urls: string[] = [];
  for (const entry of page.entries) {
    const uri = entry.review.photoThumbnails?.[0] || entry.review.photos[0];
    if (uri?.trim()) {
      urls.push(uri.trim());
      if (urls.length >= PREFETCH_THUMBNAIL_COUNT) break;
    }
  }
  if (urls.length === 0) return;
  // Clearing a guest session also clears this cache. Only load the native image
  // module when there are thumbnails to prefetch.
  const { Image } = require("expo-image") as typeof import("expo-image");
  if (typeof Image?.prefetch !== "function") return;
  void Promise.resolve(Image.prefetch(urls)).catch(() => undefined);
}

/**
 * Fetches the first Reviews page in the background and warms leading grid thumbnails
 * so opening the Reviews tab renders immediately without waiting on a cold RPC.
 */
export function loadWarmReviewFeedPage(
  scope = catalogRequestScope(),
): Promise<RecentReviewFeedPage> {
  const cached = getCachedReviewFeedPage(scope);
  if (cached && cached.fetchedAt > 0) return Promise.resolve(cached.page);

  if (inFlightPage && inFlightPage.scope === scope) {
    return inFlightPage.promise;
  }

  const promise = (async () => {
    requireCurrentCatalogScope(scope);
    const page = await getHungryService().reviews.listRecentReviewsPage({
      limit: REVIEW_FEED_WARM_FIRST_PAGE_SIZE,
    });
    requireCurrentCatalogScope(scope);
    setCachedReviewFeedPage(page, scope);
    prefetchLeadingThumbnails(page);
    return page;
  })();

  const entry: InFlightReviewPage = { scope, promise };
  inFlightPage = entry;
  void promise
    .finally(() => {
      if (inFlightPage === entry) inFlightPage = null;
    })
    .catch(() => undefined);
  return promise;
}

export async function warmReviewFeed(): Promise<void> {
  if (getServiceProvider().mode !== "supabase") return;
  const scope = catalogRequestScope();
  void hydrateReviewFeedSnapshot(scope);
  await loadWarmReviewFeedPage(scope).catch(() => undefined);
}
