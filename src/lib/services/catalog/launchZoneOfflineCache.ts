import { hungryPersistStorage } from "@/store/persistStorage";

import type {
  CatalogPage,
  CatalogPageRequest,
  CatalogPlace,
  CatalogRawDishCard,
  CatalogRawVenueCard,
} from "./index";

export const LAUNCH_ZONE_CACHE_KEY = "hungry-launch-zone-offline-v2";
/** Legacy synthetic marker stripped at read/RPC boundaries so detail RPCs never receive a non-UUID. */
export const LAUNCH_ZONE_OFFLINE_RELEASE_ID = "launch-zone-offline-v1";
/** Hard byte ceiling (~150 KB) so the cached Jurong West bundle never bloats device storage. */
export const LAUNCH_ZONE_MAX_BYTES = 150 * 1024;
/** Refresh after 7 days; offline reads within 7 days resolve in <5 ms without touching Excel/network. */
export const LAUNCH_ZONE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface TimedCatalogPage<T> {
  savedAtMs: number;
  page: CatalogPage<T>;
}

interface PendingBufferedPage<T> {
  request: CatalogPageRequest;
  page: CatalogPage<T>;
  savedAtMs: number;
  generation: number;
}

interface StoredLaunchZoneSnapshot {
  version: 2;
  placesSavedAtMs: number;
  places: CatalogPlace[];
  dishesByKey: Record<string, TimedCatalogPage<CatalogRawDishCard>>;
  venuesByKey: Record<string, TimedCatalogPage<CatalogRawVenueCard>>;
}

let memorySnapshot: StoredLaunchZoneSnapshot | null = null;
let hydratedFromStorage = false;
let hydrationPromise: Promise<StoredLaunchZoneSnapshot | null> | null = null;
let cacheGeneration = 0;
let writeQueue: Promise<void> = Promise.resolve();
let pendingDishPages: PendingBufferedPage<CatalogRawDishCard>[] = [];
let pendingVenuePages: PendingBufferedPage<CatalogRawVenueCard>[] = [];

export function getLaunchZoneCacheGeneration(): number {
  return cacheGeneration;
}

function emptySnapshot(now = Date.now()): StoredLaunchZoneSnapshot {
  return {
    version: 2,
    placesSavedAtMs: now,
    places: [],
    dishesByKey: {},
    venuesByKey: {},
  };
}

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isFreshTimestamp(savedAtMs: number, now = Date.now()): boolean {
  return Number.isFinite(savedAtMs) && now - savedAtMs <= LAUNCH_ZONE_MAX_AGE_MS;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}

function isValidPlaceRecord(value: unknown): value is CatalogPlace {
  if (!value || typeof value !== "object") return false;
  const place = value as Partial<CatalogPlace>;
  return isNonEmptyString(place.id) && isNonEmptyString(place.name);
}

function isValidDishCardRecord(value: unknown): value is CatalogRawDishCard {
  if (!value || typeof value !== "object") return false;
  const card = value as Partial<CatalogRawDishCard>;
  return (
    isNonEmptyString(card.id) &&
    isNonEmptyString(card.venueId) &&
    isNonEmptyString(card.buildingId) &&
    isNonEmptyString(card.name) &&
    isNonEmptyString(card.venueName) &&
    isNonEmptyString(card.buildingName) &&
    isNonEmptyString(card.buildingType) &&
    typeof card.price === "number" &&
    Number.isFinite(card.price) &&
    isStringArray(card.cuisineTags) &&
    isStringArray(card.dietaryFlags) &&
    isStringArray(card.sectionTags)
  );
}

function isValidVenueCardRecord(value: unknown): value is CatalogRawVenueCard {
  if (!value || typeof value !== "object") return false;
  const card = value as Partial<CatalogRawVenueCard>;
  return (
    isNonEmptyString(card.id) &&
    isNonEmptyString(card.buildingId) &&
    isNonEmptyString(card.name) &&
    isNonEmptyString(card.buildingName) &&
    isNonEmptyString(card.buildingType) &&
    typeof card.menuCount === "number" &&
    Number.isFinite(card.menuCount)
  );
}

function isValidTimedPageMap<T>(
  value: unknown,
  isValidItem: (item: unknown) => item is T,
): value is Record<string, TimedCatalogPage<T>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  for (const entry of Object.values(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== "object") return false;
    const timed = entry as Partial<TimedCatalogPage<T>>;
    if (typeof timed.savedAtMs !== "number" || !Number.isFinite(timed.savedAtMs)) return false;
    if (!timed.page || typeof timed.page !== "object") return false;
    const page = timed.page as Partial<CatalogPage<T>>;
    if (
      !Array.isArray(page.items) ||
      !page.items.every(isValidItem) ||
      typeof page.releaseId !== "string" ||
      !page.totals ||
      typeof page.totals !== "object" ||
      typeof page.totals.venues !== "number" ||
      typeof page.totals.dishes !== "number"
    ) {
      return false;
    }
  }
  return true;
}

function isValidSnapshot(value: unknown): value is StoredLaunchZoneSnapshot {
  if (!value || typeof value !== "object") return false;
  const parsed = value as Partial<StoredLaunchZoneSnapshot>;
  return Boolean(
    parsed.version === 2 &&
    typeof parsed.placesSavedAtMs === "number" &&
    Number.isFinite(parsed.placesSavedAtMs) &&
    Array.isArray(parsed.places) &&
    parsed.places.every(isValidPlaceRecord) &&
    isValidTimedPageMap(parsed.dishesByKey, isValidDishCardRecord) &&
    isValidTimedPageMap(parsed.venuesByKey, isValidVenueCardRecord),
  );
}

async function ensureHydrated(): Promise<StoredLaunchZoneSnapshot | null> {
  if (hydratedFromStorage) return memorySnapshot;
  if (hydrationPromise) return hydrationPromise;

  const expectedGen = cacheGeneration;
  let pending: Promise<StoredLaunchZoneSnapshot | null> | null = null;
  pending = (async () => {
    let loaded: StoredLaunchZoneSnapshot | null = null;
    try {
      const stored = await hungryPersistStorage?.getItem(LAUNCH_ZONE_CACHE_KEY);
      const candidate = stored?.state ?? null;
      if (isValidSnapshot(candidate)) {
        loaded = candidate;
      }
    } catch {
      loaded = null;
    }
    if (expectedGen === cacheGeneration) {
      memorySnapshot = loaded;
      hydratedFromStorage = true;
    }
    if (hydrationPromise === pending) {
      hydrationPromise = null;
    }
    return memorySnapshot;
  })();

  hydrationPromise = pending;
  return pending;
}

function enqueueSerializedWrite(
  expectedGen: number,
  task: (gen: number) => Promise<void>,
): Promise<void> {
  const nextOp = writeQueue.then(
    () => (expectedGen === cacheGeneration ? task(expectedGen) : undefined),
    () => (expectedGen === cacheGeneration ? task(expectedGen) : undefined),
  );
  writeQueue = nextOp.catch(() => undefined);
  return nextOp;
}

function pruneExpiredEntries<T>(
  entries: Record<string, TimedCatalogPage<T>>,
  now: number,
): Record<string, TimedCatalogPage<T>> {
  return Object.fromEntries(
    Object.entries(entries).filter(([, entry]) => isFreshTimestamp(entry.savedAtMs, now)),
  );
}

async function persistSnapshot(
  next: StoredLaunchZoneSnapshot,
  expectedGen: number,
  now = Date.now(),
): Promise<boolean> {
  if (expectedGen !== cacheGeneration) return false;

  // 1. Always evict expired entries before measuring byte budget so stale keys cannot block writes.
  let candidate: StoredLaunchZoneSnapshot = {
    ...next,
    dishesByKey: pruneExpiredEntries(next.dishesByKey, now),
    venuesByKey: pruneExpiredEntries(next.venuesByKey, now),
  };
  let serialized = JSON.stringify(candidate);

  // 2. If over ceiling, trim per-entry card lists to 20 items first.
  if (utf8Bytes(serialized) > LAUNCH_ZONE_MAX_BYTES) {
    candidate = {
      ...candidate,
      dishesByKey: Object.fromEntries(
        Object.entries(candidate.dishesByKey).map(([key, entry]) => [
          key,
          {
            savedAtMs: entry.savedAtMs,
            page: { ...entry.page, items: entry.page.items.slice(0, 20), nextCursor: undefined },
          },
        ]),
      ),
      venuesByKey: Object.fromEntries(
        Object.entries(candidate.venuesByKey).map(([key, entry]) => [
          key,
          {
            savedAtMs: entry.savedAtMs,
            page: { ...entry.page, items: entry.page.items.slice(0, 20), nextCursor: undefined },
          },
        ]),
      ),
    };
    serialized = JSON.stringify(candidate);
  }

  // 3. If still over ceiling, evict oldest entries (lowest savedAtMs) until within budget.
  if (utf8Bytes(serialized) > LAUNCH_ZONE_MAX_BYTES) {
    const allTimed = [
      ...Object.entries(candidate.dishesByKey).map(([key, entry]) => ({
        map: "dishes" as const,
        key,
        savedAtMs: entry.savedAtMs,
      })),
      ...Object.entries(candidate.venuesByKey).map(([key, entry]) => ({
        map: "venues" as const,
        key,
        savedAtMs: entry.savedAtMs,
      })),
    ].sort((a, b) => a.savedAtMs - b.savedAtMs);

    const dishesCopy = { ...candidate.dishesByKey };
    const venuesCopy = { ...candidate.venuesByKey };
    for (const victim of allTimed) {
      if (victim.map === "dishes") delete dishesCopy[victim.key];
      else delete venuesCopy[victim.key];
      candidate = { ...candidate, dishesByKey: dishesCopy, venuesByKey: venuesCopy };
      serialized = JSON.stringify(candidate);
      if (utf8Bytes(serialized) <= LAUNCH_ZONE_MAX_BYTES) break;
    }
    if (utf8Bytes(serialized) > LAUNCH_ZONE_MAX_BYTES) {
      return false;
    }
  }

  if (expectedGen !== cacheGeneration) return false;
  memorySnapshot = candidate;
  hydratedFromStorage = true;
  try {
    await Promise.resolve(
      hungryPersistStorage?.setItem(LAUNCH_ZONE_CACHE_KEY, { state: candidate, version: 2 }),
    );
    return expectedGen === cacheGeneration;
  } catch {
    return false;
  }
}

/**
 * Builds a normalized cache key for an unfiltered first-page launch-zone building browse,
 * distinguishing `sort` and `limit` variants while rejecting filtered, cursor, geo-bounded,
 * or explicit-release requests.
 */
export function buildLaunchZonePageCacheKey(
  request: CatalogPageRequest,
  knownBuildingIds: ReadonlySet<string>,
): string | null {
  if (!request.buildingId || !knownBuildingIds.has(request.buildingId)) return null;
  if (request.cursor || request.query?.trim() || request.releaseId?.trim()) return null;
  if (request.coordinate !== undefined || request.radiusMeters !== undefined) return null;
  if (request.cuisineTags?.length || request.dietaryFlags?.length || request.foodKeywords?.length) {
    return null;
  }
  if (request.buildingTypes?.length || request.maxPrice !== undefined || request.openOnly) {
    return null;
  }
  if (request.limit !== undefined && (!Number.isInteger(request.limit) || request.limit <= 0)) {
    return null;
  }
  const sortPart = request.sort ?? "default";
  const limitPart = request.limit !== undefined ? String(request.limit) : "default";
  return `${request.buildingId}|sort:${sortPart}|limit:${limitPart}`;
}

/** True only for an unfiltered first-page building browse that matches a cached launch-zone place. */
export function isCacheableLaunchZonePageRequest(
  request: CatalogPageRequest,
  knownBuildingIds: ReadonlySet<string>,
): request is CatalogPageRequest & { buildingId: string } {
  return buildLaunchZonePageCacheKey(request, knownBuildingIds) !== null;
}

function keyBelongsToKnownBuilding(key: string, validIds: ReadonlySet<string>): boolean {
  const sep = key.indexOf("|");
  const buildingId = sep >= 0 ? key.slice(0, sep) : key;
  return validIds.has(buildingId);
}

function toOfflinePage<T>(page: CatalogPage<T>): CatalogPage<T> {
  return {
    ...page,
    nextCursor: undefined,
    // Live catalog releases expire 24h after retirement while this cache lives 7 days;
    // omit the release ID so detail RPCs resolve the current active release instead of
    // failing on an expired UUID or a synthetic non-UUID marker.
    releaseId: "",
  };
}

export async function rememberLaunchZonePlaces(
  places: CatalogPlace[],
  now = Date.now(),
  expectedGen = cacheGeneration,
): Promise<void> {
  if (places.length === 0) return;
  await enqueueSerializedWrite(expectedGen, async (gen) => {
    const current = (await ensureHydrated()) ?? emptySnapshot(now);
    if (gen !== cacheGeneration) return;
    const validIds = new Set(places.map((p) => p.id));
    const dishesByKey: Record<string, TimedCatalogPage<CatalogRawDishCard>> = Object.fromEntries(
      Object.entries(current.dishesByKey).filter(([key]) =>
        keyBelongsToKnownBuilding(key, validIds),
      ),
    );
    const venuesByKey: Record<string, TimedCatalogPage<CatalogRawVenueCard>> = Object.fromEntries(
      Object.entries(current.venuesByKey).filter(([key]) =>
        keyBelongsToKnownBuilding(key, validIds),
      ),
    );

    // Flush any first-page reads that arrived before places finished loading, retaining only
    // pages belonging to verified launch-zone buildings from the same cache generation.
    const bufferedDishes = pendingDishPages.filter((entry) => entry.generation === gen);
    const bufferedVenues = pendingVenuePages.filter((entry) => entry.generation === gen);
    pendingDishPages = [];
    pendingVenuePages = [];

    for (const buffered of bufferedDishes) {
      const key = buildLaunchZonePageCacheKey(buffered.request, validIds);
      if (key) {
        dishesByKey[key] = {
          savedAtMs: buffered.savedAtMs,
          page: toOfflinePage(buffered.page),
        };
      }
    }
    for (const buffered of bufferedVenues) {
      const key = buildLaunchZonePageCacheKey(buffered.request, validIds);
      if (key) {
        venuesByKey[key] = {
          savedAtMs: buffered.savedAtMs,
          page: toOfflinePage(buffered.page),
        };
      }
    }

    await persistSnapshot(
      {
        version: 2,
        placesSavedAtMs: now,
        places,
        dishesByKey,
        venuesByKey,
      },
      gen,
      now,
    );
  });
}

export async function readCachedLaunchZonePlaces(now = Date.now()): Promise<CatalogPlace[] | null> {
  const snapshot = await ensureHydrated();
  if (
    !snapshot ||
    snapshot.places.length === 0 ||
    !isFreshTimestamp(snapshot.placesSavedAtMs, now)
  ) {
    return null;
  }
  return snapshot.places;
}

export async function rememberLaunchZoneDishesPage(
  request: CatalogPageRequest,
  page: CatalogPage<CatalogRawDishCard>,
  now = Date.now(),
  expectedGen = cacheGeneration,
): Promise<void> {
  if (!request.buildingId) return;
  await enqueueSerializedWrite(expectedGen, async (gen) => {
    const snapshot = await ensureHydrated();
    if (gen !== cacheGeneration) return;
    if (!snapshot || snapshot.places.length === 0) {
      if (pendingDishPages.length < 16) {
        pendingDishPages.push({ request, page, savedAtMs: now, generation: gen });
      }
      return;
    }
    const knownIds = new Set(snapshot.places.map((p) => p.id));
    const key = buildLaunchZonePageCacheKey(request, knownIds);
    if (!key) return;
    await persistSnapshot(
      {
        ...snapshot,
        dishesByKey: {
          ...snapshot.dishesByKey,
          [key]: {
            savedAtMs: now,
            page: toOfflinePage(page),
          },
        },
      },
      gen,
      now,
    );
  });
}

export async function readCachedLaunchZoneDishesPage(
  request: CatalogPageRequest,
  now = Date.now(),
): Promise<CatalogPage<CatalogRawDishCard> | null> {
  const snapshot = await ensureHydrated();
  if (!snapshot || snapshot.places.length === 0) return null;
  const knownIds = new Set(snapshot.places.map((p) => p.id));
  const key = buildLaunchZonePageCacheKey(request, knownIds);
  if (!key) return null;
  const entry = snapshot.dishesByKey[key];
  if (!entry || !isFreshTimestamp(entry.savedAtMs, now)) return null;
  return entry.page;
}

export async function rememberLaunchZoneVenuesPage(
  request: CatalogPageRequest,
  page: CatalogPage<CatalogRawVenueCard>,
  now = Date.now(),
  expectedGen = cacheGeneration,
): Promise<void> {
  if (!request.buildingId) return;
  await enqueueSerializedWrite(expectedGen, async (gen) => {
    const snapshot = await ensureHydrated();
    if (gen !== cacheGeneration) return;
    if (!snapshot || snapshot.places.length === 0) {
      if (pendingVenuePages.length < 16) {
        pendingVenuePages.push({ request, page, savedAtMs: now, generation: gen });
      }
      return;
    }
    const knownIds = new Set(snapshot.places.map((p) => p.id));
    const key = buildLaunchZonePageCacheKey(request, knownIds);
    if (!key) return;
    await persistSnapshot(
      {
        ...snapshot,
        venuesByKey: {
          ...snapshot.venuesByKey,
          [key]: {
            savedAtMs: now,
            page: toOfflinePage(page),
          },
        },
      },
      gen,
      now,
    );
  });
}

export async function readCachedLaunchZoneVenuesPage(
  request: CatalogPageRequest,
  now = Date.now(),
): Promise<CatalogPage<CatalogRawVenueCard> | null> {
  const snapshot = await ensureHydrated();
  if (!snapshot || snapshot.places.length === 0) return null;
  const knownIds = new Set(snapshot.places.map((p) => p.id));
  const key = buildLaunchZonePageCacheKey(request, knownIds);
  if (!key) return null;
  const entry = snapshot.venuesByKey[key];
  if (!entry || !isFreshTimestamp(entry.savedAtMs, now)) return null;
  return entry.page;
}

export function clearLaunchZoneOfflineCache(): void {
  cacheGeneration += 1;
  memorySnapshot = null;
  hydratedFromStorage = true;
  hydrationPromise = null;
  pendingDishPages = [];
  pendingVenuePages = [];
  writeQueue = writeQueue
    .then(
      () =>
        Promise.resolve(hungryPersistStorage?.removeItem(LAUNCH_ZONE_CACHE_KEY)).then(
          () => undefined,
        ),
      () =>
        Promise.resolve(hungryPersistStorage?.removeItem(LAUNCH_ZONE_CACHE_KEY)).then(
          () => undefined,
        ),
    )
    .catch(() => undefined);
}

/** Test-only reset to simulate a cold boot before storage hydration has occurred. */
export function __resetLaunchZoneCacheMemoryForTest(): void {
  cacheGeneration += 1;
  memorySnapshot = null;
  hydratedFromStorage = false;
  hydrationPromise = null;
  pendingDishPages = [];
  pendingVenuePages = [];
}
