import { useCallback, useEffect, useRef, useState } from "react";

import {
  buildRadiusRings,
  ENDLESS_ERROR_RETRY_COOLDOWN_MS,
  formatRingDividerLabel,
} from "@/features/discover/useEndlessDishRail";
import { reportError } from "@/lib/monitoring/reportError";
import type { CatalogCoordinate, CatalogPlace } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";

const PLACES_PAGE_LIMIT = 20;

type PlacesState = {
  key: string;
  places: CatalogPlace[];
  ringIndex: number;
  done: boolean;
  lastErrorAt?: number;
};

/**
 * Progressive radius-ring loader for Food Directories (`listPlaces`): fetches 3 km immediately
 * and expands through 6 km, 12 km, and 25 km SG-wide as the user scrolls horizontally.
 */
export function useEndlessPlacesRail(
  coordinate: CatalogCoordinate | null,
  options: { enabled?: boolean; initialRadiusMeters?: number; reloadKey?: number } = {},
) {
  const enabled = options.enabled ?? true;
  const initialRadius = options.initialRadiusMeters ?? 3000;
  const reloadKey = options.reloadKey ?? 0;
  const key =
    enabled && coordinate
      ? `${coordinate.latitude.toFixed(3)}:${coordinate.longitude.toFixed(3)}:${initialRadius}:${reloadKey}`
      : null;

  const [state, setState] = useState<PlacesState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const coordRef = useRef(coordinate);
  const stateRef = useRef(state);

  useEffect(() => {
    coordRef.current = coordinate;
  }, [coordinate]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    inFlight.current = null;
  }, [key]);

  const loadRing = useCallback(
    (targetRingIndex?: number) => {
      const coord = coordRef.current;
      if (!key || !coord || inFlight.current === key) return;
      const prior = stateRef.current?.key === key ? stateRef.current : undefined;
      if (prior?.done && targetRingIndex === undefined) return;
      if (
        targetRingIndex === undefined &&
        prior?.lastErrorAt !== undefined &&
        Date.now() - prior.lastErrorAt < ENDLESS_ERROR_RETRY_COOLDOWN_MS
      ) {
        return;
      }

      const rings = buildRadiusRings(initialRadius);
      const nextRingIndex = targetRingIndex ?? (prior ? prior.ringIndex + 1 : 0);
      if (nextRingIndex >= rings.length) {
        setState((latest) =>
          latest?.key === key
            ? { ...latest, done: true }
            : { key, places: [], ringIndex: rings.length - 1, done: true },
        );
        return;
      }
      const radiusMeters = rings[nextRingIndex];
      inFlight.current = key;
      setLoadingKey(key);
      void getCatalogRawService()
        .listPlaces({
          coordinate: coord,
          radiusMeters,
          limit: PLACES_PAGE_LIMIT,
        })
        .then((fetched) => {
          if (inFlight.current !== key) return;
          setState((latest) => {
            const base: PlacesState =
              latest?.key === key ? latest : { key, places: [], ringIndex: 0, done: false };
            const seen = new Set(base.places.map((p) => p.id));
            const added = fetched.filter((p) => !seen.has(p.id));
            return {
              key,
              places: added.length ? [...base.places, ...added] : base.places,
              ringIndex: nextRingIndex,
              done: nextRingIndex + 1 >= rings.length,
              lastErrorAt: undefined,
            };
          });
        })
        .catch((error: unknown) => {
          reportError(error, { surface: "discover_home_endless_places" });
          const now = Date.now();
          setState((latest) =>
            latest?.key === key
              ? { ...latest, lastErrorAt: now }
              : // One before the ring that failed, so the next read asks for that one again.
                { key, places: [], ringIndex: nextRingIndex - 1, done: false, lastErrorAt: now },
          );
        })
        .finally(() => {
          if (inFlight.current === key) {
            inFlight.current = null;
            setLoadingKey(null);
          }
        });
    },
    [initialRadius, key],
  );

  // Auto-load ring 0 when enabled & coordinate changes
  useEffect(() => {
    if (!key) return;
    if (stateRef.current?.key === key) return;
    loadRing(0);
  }, [key, loadRing]);

  const loadMore = useCallback(() => loadRing(), [loadRing]);
  const activeState = state && state.key === key ? state : null;
  const rings = buildRadiusRings(initialRadius);
  const currentRing = activeState
    ? rings[Math.max(0, Math.min(activeState.ringIndex, rings.length - 1))]
    : initialRadius;
  const nextRingLabel =
    activeState && activeState.ringIndex + 1 < rings.length
      ? formatRingDividerLabel(currentRing, rings[activeState.ringIndex + 1])
      : undefined;

  return {
    places: activeState ? activeState.places : EMPTY_PLACES,
    loadMore,
    hasMore: Boolean(key) && !activeState?.done,
    isLoadingMore: Boolean(key && loadingKey === key),
    nextRingLabel,
  };
}

const EMPTY_PLACES: CatalogPlace[] = [];
