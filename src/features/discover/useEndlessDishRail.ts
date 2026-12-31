import { useCallback, useEffect, useRef, useState } from "react";

import { catalogDishToBite } from "@/features/discover/catalogDishBite";
import type { CatalogPageRequest } from "@/lib/services/catalog";
import { reportError } from "@/lib/monitoring/reportError";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import type { Bite } from "@/lib/services/types";

/** Dishes one catalogue page adds to a rail or See More list. */
export const ENDLESS_RAIL_PAGE = 48;
/** Kept for backwards compatibility with legacy callers; virtualization removes the hard cap. */
export const ENDLESS_RAIL_MAX = Number.MAX_SAFE_INTEGER;
/** Progressive distance rings (metres) stepped automatically as each ring exhausts. */
export const DISTANCE_RINGS_METERS = [3000, 6000, 12000, 25000] as const;
/** Cooldown before retrying after a transient page error. */
export const ENDLESS_ERROR_RETRY_COOLDOWN_MS = 3000;

export type EndlessRailItem<T> =
  | { kind: "item"; key: string; data: T }
  | { kind: "divider"; key: string; label: string; dividerKind: "ring" | "continuation" };

export function formatRingDividerLabel(prevRadiusMeters: number, nextRadiusMeters: number): string {
  if (nextRadiusMeters >= 25000) return "All of Singapore";
  const fromKm = Math.round(prevRadiusMeters / 1000);
  const toKm = Math.round(nextRadiusMeters / 1000);
  return `Further out · ${fromKm}–${toKm} km`;
}

export function buildRadiusRings(initialRadiusMeters?: number): number[] {
  const start = initialRadiusMeters && initialRadiusMeters > 0 ? initialRadiusMeters : 3000;
  const larger = DISTANCE_RINGS_METERS.filter((ring) => ring > start);
  return [start, ...larger];
}

function isNarrowedDishRequest(request: Omit<CatalogPageRequest, "cursor" | "limit">): boolean {
  return Boolean(
    request.maxPrice !== undefined ||
    (request.foodKeywords && request.foodKeywords.length > 0) ||
    (request.cuisineTags && request.cuisineTags.length > 0) ||
    request.query?.trim(),
  );
}

type RailState = {
  key: string;
  bites: Bite[];
  pages: Bite[][];
  entries: EndlessRailItem<Bite>[];
  ringIndex: number;
  inContinuation: boolean;
  cursor?: string;
  pendingDivider?: { key: string; label: string; dividerKind: "ring" | "continuation" };
  done: boolean;
  /** The last page could not be read; `retry` asks for it again. */
  failed?: boolean;
  lastErrorAt?: number;
};

/**
 * More dishes for a Home rail or See More list: each call to `loadMore` reads the next
 * catalogue page for the same request, appending an immutable chunk onto `pages` so
 * earlier cards never re-sort or jump when new pages arrive.
 *
 * When a coordinate is provided (and `expandRings` is not disabled), exhausting a ring's cursor
 * automatically steps outward through `DISTANCE_RINGS_METERS` (`3 -> 6 -> 12 -> 25 km`) with
 * an inline divider entry. After the widest ring exhausts on a narrowed rail (`maxPrice`,
 * `foodKeywords`, `cuisineTags`, `query`), Option A continuation transitions into general
 * taste-ranked nearby dishes while strictly preserving `dietaryFlags`.
 */
export function useEndlessDishRail(
  request: Omit<CatalogPageRequest, "cursor" | "limit"> | null,
  options: {
    /** Automatically step outward through radius rings. Defaults to true when `coordinate` is set. */
    expandRings?: boolean;
    /** Option A continuation into general nearby dishes after SG-wide exact matches exhaust. */
    continuationOnExhaust?: boolean;
  } = {},
) {
  const expandRings = options.expandRings ?? Boolean(request?.coordinate);
  const continuationOnExhaust = options.continuationOnExhaust ?? expandRings;
  const key = request ? JSON.stringify([request, expandRings, continuationOnExhaust]) : null;
  const [state, setState] = useState<RailState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const requestRef = useRef(request);
  const stateRef = useRef(state);
  const optionsRef = useRef({ expandRings, continuationOnExhaust });

  useEffect(() => {
    requestRef.current = request;
  }, [request]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    optionsRef.current = { expandRings, continuationOnExhaust };
  }, [continuationOnExhaust, expandRings]);
  useEffect(() => {
    inFlight.current = null;
  }, [key]);

  const loadMore = useCallback(() => {
    const current = requestRef.current;
    if (!key || !current || inFlight.current === key) return;
    const prior = stateRef.current?.key === key ? stateRef.current : undefined;
    if (prior?.done) return;
    if (
      prior?.lastErrorAt !== undefined &&
      Date.now() - prior.lastErrorAt < ENDLESS_ERROR_RETRY_COOLDOWN_MS
    ) {
      return;
    }

    const { expandRings: canExpand, continuationOnExhaust: canContinue } = optionsRef.current;
    const rings = canExpand
      ? buildRadiusRings(current.radiusMeters)
      : [current.radiusMeters ?? 3000];
    const ringIndex = prior?.ringIndex ?? 0;
    const inContinuation = prior?.inContinuation ?? false;
    const activeRadius = rings[Math.min(ringIndex, rings.length - 1)];

    const pageRequest: CatalogPageRequest = inContinuation
      ? {
          coordinate: current.coordinate,
          radiusMeters: rings[rings.length - 1],
          // Strictly keep dietary flags intact across continuation.
          ...(current.dietaryFlags?.length ? { dietaryFlags: current.dietaryFlags } : {}),
          sort: "quality",
          cursor: prior?.cursor,
          limit: ENDLESS_RAIL_PAGE,
        }
      : {
          ...current,
          ...(current.coordinate ? { radiusMeters: activeRadius } : {}),
          cursor: prior?.cursor,
          limit: ENDLESS_RAIL_PAGE,
        };

    inFlight.current = key;
    setLoadingKey(key);
    void getCatalogRawService()
      .listDishes(pageRequest)
      .then((page) => {
        if (inFlight.current !== key) return;
        setState((latest) => {
          const base: RailState =
            latest?.key === key
              ? latest
              : {
                  key,
                  bites: [],
                  pages: [],
                  entries: [],
                  ringIndex: 0,
                  inContinuation: false,
                  done: false,
                };
          const seen = new Set(base.bites.map((bite) => bite.dishId));
          const added = page.items
            .filter((item) => !seen.has(item.id))
            .map((item) => catalogDishToBite(item));
          const nextEntries = added.length
            ? [
                ...base.entries,
                ...(base.pendingDivider
                  ? [
                      {
                        kind: "divider" as const,
                        key: base.pendingDivider.key,
                        label: base.pendingDivider.label,
                        dividerKind: base.pendingDivider.dividerKind,
                      },
                    ]
                  : []),
                ...added.map((bite) => ({
                  kind: "item" as const,
                  key: bite.dishId ?? bite.id,
                  data: bite,
                })),
              ]
            : base.entries;

          const ringExhausted = !page.nextCursor || page.items.length === 0;
          let nextRingIndex = base.ringIndex;
          let nextInContinuation = base.inContinuation;
          let nextCursor = page.nextCursor;
          let nextPendingDivider = added.length ? undefined : base.pendingDivider;
          let done = false;

          if (ringExhausted) {
            if (canExpand && !base.inContinuation && base.ringIndex + 1 < rings.length) {
              const prevRadius = rings[base.ringIndex];
              nextRingIndex = base.ringIndex + 1;
              const nextRadius = rings[nextRingIndex];
              nextCursor = undefined;
              nextPendingDivider = {
                key: `ring-${nextRadius}`,
                label: formatRingDividerLabel(prevRadius, nextRadius),
                dividerKind: "ring",
              };
            } else if (
              canContinue &&
              !base.inContinuation &&
              Boolean(current.coordinate) &&
              isNarrowedDishRequest(current)
            ) {
              nextInContinuation = true;
              nextCursor = undefined;
              nextPendingDivider = {
                key: "continuation-nearby-dishes",
                label: "More nearby dishes",
                dividerKind: "continuation",
              };
            } else {
              done = true;
              nextCursor = undefined;
            }
          }

          return {
            key,
            bites: added.length ? [...base.bites, ...added] : base.bites,
            pages: added.length ? [...base.pages, added] : base.pages,
            entries: nextEntries,
            ringIndex: nextRingIndex,
            inContinuation: nextInContinuation,
            cursor: nextCursor,
            pendingDivider: nextPendingDivider,
            done,
            lastErrorAt: undefined,
          };
        });
      })
      .catch((error: unknown) => {
        reportError(error, { surface: "discover_home_endless_rail" });
        const now = Date.now();
        setState((latest) =>
          latest?.key === key
            ? { ...latest, done: true, failed: true, lastErrorAt: now }
            : {
                key,
                bites: [],
                pages: [],
                entries: [],
                ringIndex: 0,
                inContinuation: false,

                done: true,
                failed: true,
                lastErrorAt: now,
              },
        );
      })
      .finally(() => {
        if (inFlight.current === key) {
          inFlight.current = null;
          setLoadingKey(null);
        }
      });
  }, [key]);

  /** Reads the page that failed once more, only when the diner asks for it. */
  const retry = useCallback(() => {
    const prior = stateRef.current;
    if (!prior?.failed || prior.key !== key) return;
    const reopened = { ...prior, done: false, failed: false, lastErrorAt: undefined };
    stateRef.current = reopened;
    setState(reopened);
    loadMore();
  }, [key, loadMore]);

  const activeState = state && state.key === key ? state : null;
  const bites = activeState ? activeState.bites : EMPTY;
  const pages = activeState ? activeState.pages : EMPTY_PAGES;
  const entries = activeState ? activeState.entries : EMPTY_ENTRIES;
  const hasMore = Boolean(key) && !activeState?.done;
  const isLoadingMore = Boolean(key && loadingKey === key);
  const currentRadiusMeters = (() => {
    if (!request) return undefined;
    const rings = expandRings
      ? buildRadiusRings(request.radiusMeters)
      : [request.radiusMeters ?? 3000];
    return rings[Math.min(activeState?.ringIndex ?? 0, rings.length - 1)];
  })();

  return {
    hasFailed: Boolean(activeState?.failed),
    retry,
    bites,
    pages,
    entries,
    loadMore,
    isLoadingMore,
    hasMore,
    currentRadiusMeters,
    inContinuation: activeState?.inContinuation ?? false,
  };
}

const EMPTY: Bite[] = [];
const EMPTY_PAGES: Bite[][] = [];
const EMPTY_ENTRIES: EndlessRailItem<Bite>[] = [];

/**
 * Keeps page chunks from one or more async endless streams strictly in arrival order,
 * so a late-arriving page from stream B never inserts itself ahead of already-rendered
 * pages from stream A.
 */
export function useStablePageOrder(
  streams: readonly { id: string; pages: readonly (readonly Bite[])[] }[],
  resetKey: string,
): Bite[][] {
  const [orderState, setOrderState] = useState<{ resetKey: string; keys: string[] }>({
    resetKey,
    keys: [],
  });
  const baseKeys = orderState.resetKey === resetKey ? orderState.keys : [];
  const byKey = new Map<string, readonly Bite[]>();
  const nextKeys = [...baseKeys];
  let changed = orderState.resetKey !== resetKey;
  for (const stream of streams) {
    stream.pages.forEach((page, index) => {
      const pageKey = `${stream.id}:${index}`;
      byKey.set(pageKey, page);
      if (!nextKeys.includes(pageKey)) {
        nextKeys.push(pageKey);
        changed = true;
      }
    });
  }
  if (changed) {
    setOrderState({ resetKey, keys: nextKeys });
  }
  return nextKeys.flatMap((pageKey) => {
    const page = byKey.get(pageKey);
    return page ? [[...page]] : [];
  });
}
