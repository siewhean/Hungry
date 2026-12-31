import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { hasVerifiedDietaryEvidence } from "@/features/discover/dietaryEvidence";
import {
  canonicalFeaturedBrandKey,
  selectTopPhotoRichStalls,
  spotlightBrandKey,
  STALL_SPOTLIGHT_MAX_DISHES,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import {
  DISTANCE_RINGS_METERS,
  ENDLESS_ERROR_RETRY_COOLDOWN_MS,
  formatRingDividerLabel,
} from "@/features/discover/useEndlessDishRail";
import type { PreferenceStateV3 } from "@/lib/ai/preferenceEngineV3";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Coordinate, DietaryFlag, UserProfile } from "@/types/domain";

export const FEATURED_BATCH_SIZE = 10;
export const FEATURED_RINGS_METERS = DISTANCE_RINGS_METERS;
export const MAX_RECOVERY_FETCHES = 2;
export const MAX_AUTO_CONTINUATIONS = 3;

export interface FeaturedBatch {
  ringMeters: number;
  bannerLabel?: string;
  items: StallSpotlightItem[];
}

export interface FeaturedFeedEntry {
  item: StallSpotlightItem;
  distanceBanner?: string;
}

type ReserveEntry = {
  item: StallSpotlightItem;
  ringMeters: number;
};

type InfiniteState = {
  key: string;
  batches: FeaturedBatch[];
  reserveItems: ReserveEntry[];
  loadedVenueIds: string[];
  loadedBrands: string[];
  retiredVenueIds: string[];
  ringIndex: number;
  recoveryFetchesUsed: number;
  fallbackCapped: boolean;
  lastRequestFailed: boolean;
  done: boolean;
  lastErrorAt?: number;
  refillAfterExpiry?: boolean;
};

function normalizeBrandKey(name: string): string {
  return canonicalFeaturedBrandKey(name);
}

function emptyState(key: string): InfiniteState {
  return {
    key,
    batches: [],
    reserveItems: [],
    loadedVenueIds: [],
    loadedBrands: [],
    retiredVenueIds: [],
    ringIndex: 0,
    recoveryFetchesUsed: 0,
    fallbackCapped: false,
    lastRequestFailed: false,
    done: false,
  };
}

function computeBannerLabel(
  prevBatchRing: number | undefined,
  nextRing: number,
): string | undefined {
  if (prevBatchRing === undefined || nextRing <= prevBatchRing) return undefined;
  return formatRingDividerLabel(prevBatchRing, nextRing).replace(
    "Further out",
    "More featured stalls",
  );
}

// A replacement may come from a farther ring. Keep nearer cards first and
// derive banners from the surviving neighbours, never from a removed first item.
function groupByRing(entries: ReserveEntry[]): FeaturedBatch[] {
  const groups: FeaturedBatch[] = [];
  for (const { item, ringMeters } of entries.sort((a, b) => a.ringMeters - b.ringMeters)) {
    const prior = groups.at(-1);
    if (prior?.ringMeters === ringMeters) prior.items.push(item);
    else
      groups.push({
        ringMeters,
        bannerLabel: computeBannerLabel(prior?.ringMeters, ringMeters),
        items: [item],
      });
  }
  return groups;
}

// Expiry does not change the request key. Revalidate before rendering, including
// cached reserve promotions and offline resumes. Rebuild only the affected cards.
function revalidateFeatured(
  state: InfiniteState,
  flags: DietaryFlag[],
  nowMs: number,
): InfiniteState {
  if (!flags.length) return state;
  let changed = false;
  const check = (item: StallSpotlightItem) => {
    const dishes = [item.heroDish, ...item.stripDishes];
    if (
      dishes.every((dish) =>
        hasVerifiedDietaryEvidence(dish, flags, { nowMs, strictProvenance: true }),
      )
    ) {
      return item;
    }
    changed = true;
    const [next] = selectTopPhotoRichStalls({
      venues: [item.venue],
      dishesByVenueId: { [item.venue.id]: dishes },
      dietaryPreferences: flags,
      now: new Date(nowMs),
    });
    return next && { ...next, locationLabel: item.locationLabel };
  };

  const reserveItems = state.reserveItems.flatMap((entry) => {
    const item = check(entry.item);
    return item ? [{ ...entry, item }] : [];
  });
  const survivors: ReserveEntry[] = [];
  for (const batch of state.batches) {
    for (const card of batch.items) {
      const valid = check(card);
      const replacement = valid ? undefined : reserveItems.shift();
      const item = valid ?? replacement?.item;
      if (!item) continue;
      const ringMeters = replacement?.ringMeters ?? batch.ringMeters;
      survivors.push({ item, ringMeters });
    }
  }
  if (!changed) return state;
  const batches = groupByRing(survivors);
  const done = state.done || (state.fallbackCapped && reserveItems.length === 0);
  return {
    ...state,
    batches,
    reserveItems,
    done,
    refillAfterExpiry: batches.length === 0 && !done,
  };
}

/**
 * Paginated, immutable-batch Featured Stalls loader for the interleaved Home feed.
 *
 * - Keeps eligible overflow past `batchSize` in `reserveItems` (deduping brands BEFORE truncating)
 *   so zero eligible stalls are lost across pages.
 * - Limits automatic continuations per action. Only a page without new outlet IDs steps outward (`3 -> 6 -> 12 -> 25 km`).
 * - Stops cleanly when a pre-migration 6-arg RPC fallback caps results at 5 km / 24 stalls.
 * - Guards against stale in-flight responses via `requestSeqRef` + `requestKey` and clears all
 *   reserves whenever location, dietary preferences, account, or refresh epoch changes.
 * - Distinguishes network failures (`error: true`, `hasMore: true`) from empty responses.
 * - Supports in-place swapping (`replaceUnusableStall`) when a displayed card drops below 5 photos.
 */
export function useInfiniteFeaturedStalls({
  enabled,
  isOffline = false,
  isSupabaseDataSource,
  feedKey,
  gps,
  dietaryPreferences,
  omitDistance = false,
  profile,
  preferenceState,
  refreshEpoch = 0,
  batchSize = FEATURED_BATCH_SIZE,
  nowMs,
}: {
  enabled: boolean;
  /** Pauses new network fetches while preserving already-loaded Featured cards on screen. */
  isOffline?: boolean;
  isSupabaseDataSource: boolean;
  feedKey: string;
  gps?: Coordinate;
  dietaryPreferences: readonly DietaryFlag[];
  omitDistance?: boolean;
  profile?: UserProfile;
  preferenceState?: PreferenceStateV3;
  refreshEpoch?: number;
  batchSize?: number;
  /** Home clock, refreshed on foreground and minute boundaries. */
  nowMs: number;
}) {
  const dietaryKey = [...dietaryPreferences].sort().join(",");
  const coordKey = gps
    ? `${Math.round(gps.latitude * 1000) / 1000}:${Math.round(gps.longitude * 1000) / 1000}`
    : "none";
  const requestKey =
    enabled && isSupabaseDataSource && gps
      ? JSON.stringify([profile?.id ?? "", feedKey, coordKey, dietaryKey, batchSize, refreshEpoch])
      : null;

  const [state, setState] = useState<InfiniteState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [initialLoadedKey, setInitialLoadedKey] = useState<string | null>(null);
  const inFlight = useRef<{ key: string; seq: number } | null>(null);
  const requestSeqRef = useRef(0);
  const activeKeyRef = useRef<string | null>(requestKey);
  const stateRef = useRef(state);
  const inputsRef = useRef({
    gps,
    dietaryKey,
    nowMs,
    omitDistance,
    profile,
    preferenceState,
    batchSize,
    isOffline,
  });

  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    inputsRef.current = {
      gps,
      dietaryKey,
      nowMs,
      omitDistance,
      profile,
      preferenceState,
      batchSize,
      isOffline,
    };
  }, [batchSize, dietaryKey, gps, isOffline, nowMs, omitDistance, preferenceState, profile]);
  useEffect(() => {
    activeKeyRef.current = requestKey;
    inFlight.current = null;
    requestSeqRef.current += 1;
  }, [requestKey]);

  const fetchNextBatch = useCallback(
    function fetchBatch(isInitial: boolean, autoContinuations = 0, forceRetry = false) {
      const {
        gps: coord,
        dietaryKey: dKey,
        omitDistance: noDist,
        profile: prof,
        preferenceState: pref,
        batchSize: limit,
        isOffline: offline,
      } = inputsRef.current;
      if (!requestKey || !coord) return;
      if (offline) return;
      if (inFlight.current && inFlight.current.key === requestKey) return;

      const prior = stateRef.current?.key === requestKey ? stateRef.current : undefined;
      if (prior?.done) return;

      // Serve overflow from reserveItems before issuing another network request.
      if (!isInitial && prior && prior.reserveItems.length > 0) {
        const take = prior.reserveItems.slice(0, limit);
        const rest = prior.reserveItems.slice(limit);
        const prevBatchRing =
          prior.batches.length > 0 ? prior.batches[prior.batches.length - 1].ringMeters : undefined;
        const firstRing = take[0].ringMeters;
        const bannerLabel = computeBannerLabel(prevBatchRing, firstRing);
        const next: InfiniteState = {
          ...prior,
          batches: [
            ...prior.batches,
            { ringMeters: firstRing, bannerLabel, items: take.map((r) => r.item) },
          ],
          reserveItems: rest,
          refillAfterExpiry: false,
          done: prior.fallbackCapped && rest.length === 0 ? true : prior.done,
          lastRequestFailed: false,
        };
        stateRef.current = next;
        setState(next);
        return;
      }

      if (
        !isInitial &&
        !forceRetry &&
        prior?.lastErrorAt !== undefined &&
        Date.now() - prior.lastErrorAt < ENDLESS_ERROR_RETRY_COOLDOWN_MS
      ) {
        return;
      }

      const listFeaturedStallsNearby = getHungryService().discovery.listFeaturedStallsNearby;
      if (!listFeaturedStallsNearby) {
        const next = { ...emptyState(requestKey), done: true };
        stateRef.current = next;
        setState(next);
        setInitialLoadedKey(requestKey);
        return;
      }

      const ringIndex = prior?.ringIndex ?? 0;
      const radiusMeters =
        FEATURED_RINGS_METERS[Math.min(ringIndex, FEATURED_RINGS_METERS.length - 1)];
      const activeFlags = dKey ? (dKey.split(",") as DietaryFlag[]) : [];
      const excludeVenueIds = prior?.loadedVenueIds ?? [];
      const requestedStallLimit = isInitial
        ? Math.min(Math.max(limit, 6), 10)
        : Math.min(24, Math.max(limit * 2, 12));

      const seq = (requestSeqRef.current += 1);
      inFlight.current = { key: requestKey, seq };
      setLoadingKey(requestKey);

      void listFeaturedStallsNearby({
        lat: coord.latitude,
        lng: coord.longitude,
        radiusMeters,
        dietaryFlags: activeFlags,
        stallLimit: requestedStallLimit,
        dishesPerStall: isInitial ? 8 : STALL_SPOTLIGHT_MAX_DISHES,
        ...(excludeVenueIds.length > 0 ? { excludeVenueIds } : {}),
      })
        .then((result) => {
          if (
            activeKeyRef.current !== requestKey ||
            inFlight.current?.seq !== seq ||
            inFlight.current?.key !== requestKey
          ) {
            return;
          }

          let shouldContinue = false;
          const prevState = stateRef.current;
          const base: InfiniteState =
            prevState?.key === requestKey ? prevState : emptyState(requestKey);

          if (!result) {
            const next: InfiniteState = {
              ...base,
              lastRequestFailed: true,
              lastErrorAt: Date.now(),
              done: false,
            };
            stateRef.current = next;
            setState(next);
            return;
          }

          const seenVenueIds = new Set([...base.loadedVenueIds, ...base.retiredVenueIds]);
          const seenBrands = new Set(base.loadedBrands);
          const rawVenues = result.venues;
          const rawNewVenues = rawVenues.filter((v) => !seenVenueIds.has(v.id));
          // Consume the server page even when every outlet failed the client evidence check.
          // Use only mapped venues below when selecting displayable cards.
          const pageIds = new Set(result.rawVenueIds);
          for (const venue of rawNewVenues) pageIds.add(venue.id);
          const rawNewVenueIds = [...pageIds].filter((id) => id && !seenVenueIds.has(id));
          const nextExcludeIds = [...base.loadedVenueIds, ...rawNewVenueIds];

          // Rank and dedupe brands BEFORE truncating to batchSize so overflow is kept in reserve.
          const allQualified = selectTopPhotoRichStalls({
            venues: rawNewVenues,
            dishesByVenueId: result.dishesByVenueId,
            dietaryPreferences: activeFlags,
            now: new Date(inputsRef.current.nowMs),
            omitDistance: noDist,
            userOrigin: coord,
            limit: Math.max(rawNewVenues.length, limit),
            profile: prof,
            preferenceState: pref,
            recentlyShownVenueIds: base.loadedVenueIds,
          });

          const freshUnique: StallSpotlightItem[] = [];
          const freshBrandKeys: string[] = [];
          for (const candidate of allQualified) {
            const bk = spotlightBrandKey(candidate.venue);
            if (seenBrands.has(bk)) continue;
            seenBrands.add(bk);
            freshBrandKeys.push(bk);
            freshUnique.push(candidate);
          }

          const nextBrands = [...base.loadedBrands, ...freshBrandKeys];
          const pooled: ReserveEntry[] = [
            ...base.reserveItems,
            ...freshUnique.map((item) => ({ item, ringMeters: radiusMeters })),
          ];

          const fallbackCapped = Boolean(base.fallbackCapped || result.compatibilityFallbackCapped);
          // The RPC limits candidates before deduplicating photos. A short page can
          // still have unseen neighbours, so advance only when the cursor stalls.
          const ringExhausted = rawNewVenueIds.length === 0;
          let nextRingIndex = base.ringIndex;
          let done = false;
          if (fallbackCapped) {
            // Pre-migration 6-arg RPC caps results at 5 km / 24 stalls; never loop across rings.
            done = true;
          } else if (ringExhausted) {
            if (base.ringIndex + 1 < FEATURED_RINGS_METERS.length) {
              nextRingIndex = base.ringIndex + 1;
            } else {
              done = true;
            }
          }

          // Emit a batch if we filled up from pool OR hit done/ring exhaustion with partial items.
          const shouldEmitBatch =
            pooled.length > 0 &&
            (pooled.length >= limit || isInitial || freshUnique.length > 0 || done);

          let nextBatches = base.batches;
          let nextReserve = pooled;
          if (shouldEmitBatch) {
            const take = pooled.slice(0, limit);
            nextReserve = pooled.slice(limit);
            const prevBatchRing =
              base.batches.length > 0
                ? base.batches[base.batches.length - 1].ringMeters
                : undefined;
            const firstRing = take[0].ringMeters;
            const bannerLabel = computeBannerLabel(prevBatchRing, firstRing);
            nextBatches = [
              ...base.batches,
              { ringMeters: firstRing, bannerLabel, items: take.map((r) => r.item) },
            ];
          }

          const hasMore = !(done && nextReserve.length === 0);
          const emittedNothing = nextBatches.length === base.batches.length;
          if (
            emittedNothing &&
            !done &&
            !fallbackCapped &&
            autoContinuations < MAX_AUTO_CONTINUATIONS
          ) {
            shouldContinue = true;
          }

          const next: InfiniteState = {
            ...base,
            batches: nextBatches,
            refillAfterExpiry: false,
            reserveItems: nextReserve,
            loadedVenueIds: nextExcludeIds,
            loadedBrands: nextBrands,
            ringIndex: nextRingIndex,
            fallbackCapped,
            lastRequestFailed: false,
            lastErrorAt: undefined,
            done: !hasMore,
          };
          stateRef.current = next;
          setState(next);

          if (shouldContinue) {
            // Release inFlight slot for this seq before kicking off the bounded continuation.
            inFlight.current = null;
            fetchBatch(isInitial, autoContinuations + 1, false);
          }
        })
        .catch((error: unknown) => {
          reportError(error, { surface: "discover_home_infinite_featured" });
          if (
            activeKeyRef.current !== requestKey ||
            inFlight.current?.seq !== seq ||
            inFlight.current?.key !== requestKey
          ) {
            return;
          }
          const prevState = stateRef.current;
          const base: InfiniteState =
            prevState?.key === requestKey ? prevState : emptyState(requestKey);
          const next: InfiniteState = {
            ...base,
            lastRequestFailed: true,
            lastErrorAt: Date.now(),
            done: false,
          };
          stateRef.current = next;
          setState(next);
        })
        .finally(() => {
          if (inFlight.current?.seq === seq && inFlight.current?.key === requestKey) {
            inFlight.current = null;
            setLoadingKey(null);
            setInitialLoadedKey(requestKey);
          } else if (activeKeyRef.current === requestKey && inFlight.current === null) {
            setLoadingKey(null);
            setInitialLoadedKey(requestKey);
          }
        });
    },
    [requestKey],
  );

  // Kick off the first batch whenever scope/location/dietary changes (unless offline).
  useEffect(() => {
    if (!requestKey || isOffline) return;
    if (stateRef.current?.key === requestKey) return;
    fetchNextBatch(true);
  }, [fetchNextBatch, isOffline, requestKey]);

  const loadMore = useCallback(() => {
    fetchNextBatch(false, 0, false);
  }, [fetchNextBatch]);

  const retry = useCallback(() => {
    fetchNextBatch(stateRef.current?.key !== requestKey, 0, true);
  }, [fetchNextBatch, requestKey]);

  const replaceUnusableStall = useCallback(
    (venueId: string) => {
      if (!requestKey || !venueId) return;
      const latest = stateRef.current;
      if (!latest || latest.key !== requestKey) return;
      if (latest.retiredVenueIds.includes(venueId)) return;

      let replaced = false;
      let nextReserve = latest.reserveItems;
      const survivors: ReserveEntry[] = [];
      for (const batch of latest.batches) {
        for (const item of batch.items) {
          if (item.id !== venueId) {
            survivors.push({ item, ringMeters: batch.ringMeters });
            continue;
          }
          replaced = true;
          if (nextReserve.length) {
            survivors.push(nextReserve[0]);
            nextReserve = nextReserve.slice(1);
          }
        }
      }

      if (!replaced) {
        const filteredReserve = latest.reserveItems.filter((r) => r.item.id !== venueId);
        if (filteredReserve.length === latest.reserveItems.length) return;
        const next: InfiniteState = {
          ...latest,
          reserveItems: filteredReserve,
          retiredVenueIds: [...latest.retiredVenueIds, venueId],
        };
        stateRef.current = next;
        setState(next);
        return;
      }

      let nextRecoveryFetches = latest.recoveryFetchesUsed;
      let shouldRecover = false;
      if (
        nextReserve.length === 0 &&
        !latest.done &&
        !latest.fallbackCapped &&
        nextRecoveryFetches < MAX_RECOVERY_FETCHES
      ) {
        nextRecoveryFetches += 1;
        shouldRecover = true;
      }

      const next: InfiniteState = {
        ...latest,
        batches: groupByRing(survivors),
        reserveItems: nextReserve,
        retiredVenueIds: [...latest.retiredVenueIds, venueId],
        recoveryFetchesUsed: nextRecoveryFetches,
      };
      stateRef.current = next;
      setState(next);

      if (shouldRecover) {
        fetchNextBatch(false, 0, false);
      }
    },
    [fetchNextBatch, requestKey],
  );

  const activeState = useMemo(() => {
    if (!state || state.key !== requestKey) return null;
    if (!dietaryKey) return state;
    return revalidateFeatured(state, dietaryKey.split(",") as DietaryFlag[], nowMs);
  }, [state, requestKey, dietaryKey, nowMs]);

  useEffect(() => {
    // Persist the filtered queue so subsequent swaps cannot consume an expired reserve.
    if (!activeState || activeState === state || stateRef.current !== state) return;
    stateRef.current = activeState;
    setState(activeState);
  }, [activeState, state]);

  useEffect(() => {
    if (!isOffline && activeState?.refillAfterExpiry && !activeState.lastRequestFailed)
      fetchNextBatch(false);
  }, [activeState, fetchNextBatch, isOffline]);

  const entries = useMemo<FeaturedFeedEntry[]>(() => {
    if (!activeState) return EMPTY_ENTRIES;
    const flat: FeaturedFeedEntry[] = [];
    for (const batch of activeState.batches) {
      batch.items.forEach((item, idx) => {
        flat.push({
          item,
          distanceBanner: idx === 0 ? batch.bannerLabel : undefined,
        });
      });
    }
    return flat;
  }, [activeState]);

  const items = useMemo(() => entries.map((e) => e.item), [entries]);
  const isInitialLoading = Boolean(requestKey && initialLoadedKey !== requestKey);
  const isLoadingMore = Boolean(requestKey && !isInitialLoading && loadingKey === requestKey);
  const hasMore = Boolean(requestKey) && !activeState?.done;
  const error = Boolean(activeState?.lastRequestFailed);
  const reserveCount = activeState?.reserveItems.length ?? 0;

  return {
    entries,
    items,
    loading: isInitialLoading,
    isLoadingMore,
    hasMore,
    error,
    reserveCount,
    loadMore,
    retry,
    replaceUnusableStall,
  };
}

const EMPTY_ENTRIES: FeaturedFeedEntry[] = [];
