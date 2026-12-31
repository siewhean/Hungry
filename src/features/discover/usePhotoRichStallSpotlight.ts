import { useEffect, useMemo, useState } from "react";

import {
  selectTopPhotoRichStalls,
  STALL_SPOTLIGHT_COUNT,
  type StallSpotlightItem,
} from "@/features/discover/stallSpotlight";
import type { DiscoverRepositoryLookup } from "@/features/discover/useDiscoverFeed";
import type { PreferenceStateV3 } from "@/lib/ai/preferenceEngineV3";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { FeaturedStallsNearbyResult } from "@/lib/services/types";
import type {
  Coordinate,
  DietaryFlag,
  DishDetail,
  UserProfile,
  VenueSummary,
} from "@/types/domain";

const CANDIDATE_VENUE_BATCH_LIMIT = 60;
const FEATURED_RPC_CACHE_TTL_MS = 60_000;
const FEATURED_COORD_STEP = 1000;
const FEATURED_CACHE_LIMIT = 12;

const featuredRpcCache = new Map<
  string,
  { result: FeaturedStallsNearbyResult; expiresAt: number }
>();

export function clearFeaturedStallsCache(): void {
  featuredRpcCache.clear();
}

function featuredCacheKey(gps: Coordinate, dietaryPreferences: readonly DietaryFlag[]): string {
  const lat = Math.round(gps.latitude * FEATURED_COORD_STEP) / FEATURED_COORD_STEP;
  const lng = Math.round(gps.longitude * FEATURED_COORD_STEP) / FEATURED_COORD_STEP;
  return JSON.stringify([lat, lng, [...dietaryPreferences].sort()]);
}

export function useFeaturedStallsState({
  venues,
  dietaryPreferences,
  repositoryLookup,
  isSupabaseDataSource,
  feedKey,
  enabled,
  omitDistance = false,
  limit = STALL_SPOTLIGHT_COUNT,
  gps,
  profile,
  preferenceState,
  recentlyShownVenueIds,
  refreshEpoch = 0,
}: {
  venues: readonly VenueSummary[];
  dietaryPreferences: readonly DietaryFlag[];
  repositoryLookup: Pick<DiscoverRepositoryLookup, "listDishesByVenue">;
  isSupabaseDataSource: boolean;
  feedKey: string;
  enabled: boolean;
  omitDistance?: boolean;
  limit?: number;
  gps?: Coordinate;
  profile?: UserProfile;
  preferenceState?: PreferenceStateV3;
  recentlyShownVenueIds?: readonly string[];
  refreshEpoch?: number;
}) {
  const [remote, setRemote] = useState<{
    batch: { key: string; ids: string[] };
    byVenueId: Record<string, DishDetail[]>;
    rpcVenues?: VenueSummary[];
  }>();

  const candidateVenueIds = useMemo(() => {
    const prioritized = [...venues].sort((a, b) => {
      const aHasTop = Number(Boolean(a.topDishId));
      const bHasTop = Number(Boolean(b.topDishId));
      if (bHasTop !== aHasTop) return bHasTop - aHasTop;
      return (
        (a.distanceMeters ?? Number.POSITIVE_INFINITY) -
        (b.distanceMeters ?? Number.POSITIVE_INFINITY)
      );
    });
    return Array.from(new Set(prioritized.map((v) => v.id))).slice(0, CANDIDATE_VENUE_BATCH_LIMIT);
  }, [venues]);

  // Compare by batch identity during render, before effects run. Returning to an earlier
  // feed after a failed request must not revive its old menu, even with identical venue IDs.
  const candidateSignature =
    enabled && isSupabaseDataSource && (candidateVenueIds.length > 0 || Boolean(gps))
      ? JSON.stringify(candidateVenueIds)
      : null;
  const dietaryKey = [...dietaryPreferences].sort().join(",");
  const scope = JSON.stringify([
    profile?.id,
    feedKey,
    gps ? featuredCacheKey(gps, dietaryPreferences) : dietaryKey,
    limit,
  ]);
  const requestKey = JSON.stringify([scope, refreshEpoch]);
  const batch = useMemo(
    () =>
      candidateSignature
        ? { key: requestKey, ids: JSON.parse(candidateSignature) as string[] }
        : null,
    [candidateSignature, requestKey],
  );
  const remoteByVenueId = remote && remote.batch === batch ? remote.byVenueId : undefined;
  const remoteVenues = remote && remote.batch === batch ? remote.rpcVenues : undefined;

  const gpsLat = gps?.latitude;
  const gpsLng = gps?.longitude;

  useEffect(() => {
    if (!batch) return;
    const discovery = getHungryService().discovery;
    const listFeaturedStallsNearby = discovery.listFeaturedStallsNearby;
    const listDishesForVenues = discovery.listDishesForVenues;
    const activeFlags = dietaryKey ? (dietaryKey.split(",") as DietaryFlag[]) : [];

    let active = true;

    const loadFallbackBatch = async () => {
      if (!listDishesForVenues || batch.ids.length === 0) return;
      try {
        const grouped = await listDishesForVenues(batch.ids);
        if (active && grouped) setRemote({ batch, byVenueId: grouped });
      } catch {
        // Spotlight degrades gracefully to already-loaded dishes on error.
      }
    };

    const load = async () => {
      if (gpsLat !== undefined && gpsLng !== undefined && listFeaturedStallsNearby) {
        const cacheKey = batch.key;
        const cached = profile?.id ? featuredRpcCache.get(cacheKey) : undefined;
        if (cached && cached.expiresAt > Date.now()) {
          if (active) {
            setRemote({
              batch,
              byVenueId: cached.result.dishesByVenueId,
              rpcVenues: cached.result.venues,
            });
          }
          return;
        }
        try {
          const result = await listFeaturedStallsNearby({
            lat: gpsLat,
            lng: gpsLng,
            radiusMeters: 3000,
            dietaryFlags: activeFlags,
            stallLimit: Math.max(12, limit * 2),
            dishesPerStall: 12,
          });
          if (!active) return;
          if (result) {
            if (profile?.id) {
              featuredRpcCache.delete(cacheKey);
              for (const [key, entry] of featuredRpcCache) {
                if (entry.expiresAt <= Date.now() || featuredRpcCache.size >= FEATURED_CACHE_LIMIT)
                  featuredRpcCache.delete(key);
              }
              featuredRpcCache.set(cacheKey, {
                result,
                expiresAt: Date.now() + FEATURED_RPC_CACHE_TTL_MS,
              });
            }
            setRemote({
              batch,
              byVenueId: result.dishesByVenueId,
              rpcVenues: result.venues,
            });
            return;
          }
        } catch {
          // RPC not deployed or failed — fall back cleanly to the venue batch read.
        }
      }
      await loadFallbackBatch();
    };

    void load().finally(() => {
      // An unavailable RPC and an empty fallback must also finish loading.
      if (active)
        setRemote((current) => (current?.batch === batch ? current : { batch, byVenueId: {} }));
    });

    return () => {
      active = false;
    };
  }, [batch, dietaryKey, gpsLat, gpsLng, limit, profile?.id]);

  const mergedVenues = useMemo(() => {
    if (!remoteVenues || remoteVenues.length === 0) return venues;
    const byId = new Map(venues.map((v) => [v.id, v]));
    for (const v of remoteVenues) byId.set(v.id, v);
    return Array.from(byId.values());
  }, [remoteVenues, venues]);

  const mergedDishesByVenueId = useMemo(() => {
    const map = new Map<string, DishDetail[]>();
    for (const venue of mergedVenues) {
      const localDishes = repositoryLookup.listDishesByVenue(venue.id);
      const remoteDishes = remoteByVenueId?.[venue.id] ?? [];
      if (localDishes.length === 0 && remoteDishes.length === 0) continue;
      const byDishId = new Map<string, DishDetail>();
      for (const dish of localDishes) byDishId.set(dish.id, dish);
      for (const dish of remoteDishes) byDishId.set(dish.id, dish);
      map.set(venue.id, Array.from(byDishId.values()));
    }
    return map;
  }, [mergedVenues, remoteByVenueId, repositoryLookup]);

  // Penalise the last displayed set only on a deliberate refresh. Keep it stable
  // through loading frames, including a refresh that temporarily empties the rail.
  const [rotation, setRotation] = useState<{
    scope: string;
    epoch: number;
    shown: string[];
    previous?: readonly string[];
  }>();
  const previous =
    rotation?.scope === scope
      ? rotation.epoch === refreshEpoch
        ? rotation.previous
        : rotation.shown
      : undefined;
  const cards = useMemo(() => {
    if (!enabled) return [];
    return selectTopPhotoRichStalls({
      venues: mergedVenues,
      dishesByVenueId: mergedDishesByVenueId,
      dietaryPreferences,
      limit,
      omitDistance,
      profile,
      preferenceState,
      recentlyShownVenueIds: recentlyShownVenueIds ?? previous,
      allowLegacyMockMedia: !isSupabaseDataSource,
    });
  }, [
    dietaryPreferences,
    enabled,
    limit,
    mergedDishesByVenueId,
    mergedVenues,
    isSupabaseDataSource,
    previous,
    omitDistance,
    preferenceState,
    profile,
    recentlyShownVenueIds,
  ]);
  if (
    cards.length &&
    (rotation?.scope !== scope ||
      rotation.epoch !== refreshEpoch ||
      rotation.shown.length !== cards.length ||
      cards.some((item, i) => rotation.shown[i] !== item.id))
  ) {
    setRotation({ scope, epoch: refreshEpoch, shown: cards.map((item) => item.id), previous });
  }
  return { cards, loading: Boolean(batch && remote?.batch !== batch) };
}

export function usePhotoRichStallSpotlight(
  props: Parameters<typeof useFeaturedStallsState>[0],
): StallSpotlightItem[] {
  return useFeaturedStallsState(props).cards;
}
