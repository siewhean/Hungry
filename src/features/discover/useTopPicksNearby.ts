import { useCallback, useEffect, useState } from "react";

import type { MealSlot } from "@/features/discover/mealTime";
import { catalogReadOutcome, catalogRequestScope } from "@/lib/services/catalogReads";
import type { PickRead } from "@/lib/monitoring/homePickTiming";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { DiscoveryLocationFeed } from "@/lib/services/types";
import type { Coordinate, DietaryFlag } from "@/types/domain";

const TOP_PICKS_CACHE_TTL_MS = 60_000;
/** Quantize GPS to ~25 m steps (0.00022 deg) so minor jitter does not spam the RPC. */
const TOP_PICKS_COORD_STEP = 4000;

type CachedTopPicks = {
  feed: DiscoveryLocationFeed;
  expiresAt: number;
};

const topPicksCache = new Map<string, CachedTopPicks>();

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

export function useTopPicksNearby({
  enabled,
  now,
  accountId,
  refreshEpoch,
  gps,
  slot,
  dietaryFlags,
  maxPrice,
}: {
  enabled: boolean;
  now: number;
  accountId: string;
  refreshEpoch: number;
  gps: Coordinate | undefined;
  slot: MealSlot;
  dietaryFlags: readonly DietaryFlag[];
  maxPrice?: number;
}) {
  const [version, setVersion] = useState(0);
  const key =
    enabled && gps
      ? JSON.stringify([
          catalogRequestScope(),
          accountId,
          refreshEpoch,
          topPicksRequestKey({ gps, slot, dietaryFlags, maxPrice }),
        ])
      : null;
  const [state, setState] = useState<{
    key: string;
    version: number;
    timing?: PickRead;
    expiresAt?: number;
    feed?: DiscoveryLocationFeed;
    blocked?: boolean;
  } | null>(null);
  const reload = useCallback(() => {
    if (key) topPicksCache.delete(key);
    setVersion((n) => n + 1);
  }, [key]);

  useEffect(() => {
    if (!key || !gps) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let expire: ReturnType<typeof setTimeout> | undefined;
    const load = async (refresh = false) => {
      const cached = refresh ? undefined : topPicksCache.get(key);
      try {
        const result = cached && cached.expiresAt > Date.now() ? cached : undefined;
        const feed =
          result?.feed ??
          (await getHungryService().discovery.listTopPicksNearby?.({
            lat: gps.latitude,
            lng: gps.longitude,
            radiusMeters: 1000,
            mealSlot: slot,
            dietaryFlags: [...dietaryFlags],
            maxPrice,
            perStallLimit: 3,
            limit: 36,
          }));
        if (!active) return;
        if (feed && !feed.needsEnrichment && !feed.isFallback) {
          const expiresAt = result?.expiresAt ?? Date.now() + TOP_PICKS_CACHE_TTL_MS;
          topPicksCache.delete(key);
          if (topPicksCache.size >= 12) {
            const oldest = topPicksCache.keys().next().value;
            if (oldest !== undefined) topPicksCache.delete(oldest);
          }
          topPicksCache.set(key, { feed, expiresAt });
          // Revalidate before expiry so a healthy read never unmounts the card.
          // If that request stalls, stop showing expired evidence at the deadline.
          clearTimeout(expire);
          const remaining = Math.max(0, expiresAt - Date.now());
          timer = setTimeout(() => void load(true), Math.max(0, remaining - 5000));
          expire = setTimeout(() => {
            if (active) setState(null);
          }, remaining);
          setState({
            key,
            version,
            feed,
            expiresAt,
            timing: { readyAt: Date.now(), fromCache: Boolean(result) },
          });
          return;
        }
        clearTimeout(expire);
        setState({ key, version, feed });
      } catch (error: unknown) {
        if (!active) return;
        clearTimeout(expire);
        const outcome = catalogReadOutcome(error);
        if (outcome !== "cancelled") reportError(error, { surface: "home_top_picks_nearby" });
        setState({ key, version, blocked: outcome === "auth" || outcome === "cancelled" });
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(expire);
    };
  }, [dietaryFlags, gps, key, maxPrice, reload, slot, version]);

  const current =
    state &&
    state.key === key &&
    state.version === version &&
    (state.expiresAt == null || now < state.expiresAt)
      ? state
      : null;
  return {
    feed: current?.feed,
    timing: current?.timing,
    loading: Boolean(key && !current),
    blocked: current?.blocked,
    reload,
  };
}
