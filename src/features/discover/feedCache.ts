import { clearDiscoverSnapshotCache } from "@/features/discover/discoverSnapshotCache";
import type { DiscoveryLocationFeed } from "@/lib/services/types";

/** Warm results only live in memory. The feed RPC does not vouch for offline display rights. */
export const DISCOVER_FEED_CACHE_MAX_AGE_MS = 30_000;
const MAX_ENTRIES = 8;

type Entry = {
  promise: Promise<DiscoveryLocationFeed | undefined>;
  value?: DiscoveryLocationFeed;
  expiresAt?: number;
};

const firstPages = new Map<string, Entry>();

export function readDiscoverFirstPage(
  key: string,
  load: () => Promise<DiscoveryLocationFeed | undefined>,
  fresh = false,
  now: () => number = Date.now,
) {
  const existing = firstPages.get(key);
  if (existing && (existing.expiresAt === undefined || (!fresh && existing.expiresAt > now()))) {
    firstPages.delete(key);
    firstPages.set(key, existing);
    return existing.promise;
  }

  const promise = Promise.resolve().then(load);
  const entry: Entry = { promise };
  firstPages.delete(key);
  firstPages.set(key, entry);
  if (firstPages.size > MAX_ENTRIES) {
    const oldest = firstPages.keys().next().value;
    if (oldest !== undefined) firstPages.delete(oldest);
  }

  void promise.then(
    (feed) => {
      if (firstPages.get(key) !== entry) return;
      if (feed && !feed.isFallback) {
        entry.value = feed;
        entry.expiresAt = now() + DISCOVER_FEED_CACHE_MAX_AGE_MS;
      } else {
        firstPages.delete(key);
      }
    },
    () => {
      if (firstPages.get(key) === entry) firstPages.delete(key);
    },
  );
  return promise;
}

export function peekDiscoverFirstPage(key: string, now = Date.now()) {
  const entry = firstPages.get(key);
  return entry?.expiresAt !== undefined && entry.expiresAt > now
    ? { promise: entry.promise, expiresAt: entry.expiresAt }
    : undefined;
}

export function peekSettledDiscoverFirstPage(key: string, now = Date.now()) {
  const entry = firstPages.get(key);
  return entry?.value && entry.expiresAt !== undefined && entry.expiresAt > now
    ? { feed: entry.value, expiresAt: entry.expiresAt }
    : undefined;
}

export function discardDiscoverFirstPage(key: string) {
  firstPages.delete(key);
}

const publicationVersions = new Map<string, number>();

export function observeDiscoverPublicationVersion(
  projectHost: string,
  version: number,
): number | undefined {
  const previous = publicationVersions.get(projectHost);
  if (previous === undefined || version > previous) {
    publicationVersions.set(projectHost, version);
  }
  return previous;
}

export function restoreDiscoverPublicationVersion(
  projectHost: string,
  version?: number,
): Promise<void> {
  if (version !== undefined) {
    publicationVersions.set(projectHost, version);
  }
  return Promise.resolve();
}

export function resetDiscoverPublicationVersionsForTests(): void {
  publicationVersions.clear();
}

export function clearCachedDiscoverFeed() {
  firstPages.clear();
  clearDiscoverSnapshotCache();
}
