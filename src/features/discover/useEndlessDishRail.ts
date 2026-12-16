import { useCallback, useEffect, useRef, useState } from "react";

import { catalogDishToBite } from "@/features/discover/catalogDishBite";
import type { CatalogPageRequest, CatalogRawDishCard } from "@/lib/services/catalog";
import { reportError } from "@/lib/monitoring/reportError";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import type { Bite } from "@/lib/services/types";

/** Dishes one catalogue page adds to a rail or See More list. */
export const ENDLESS_RAIL_PAGE = 48;
/** A rail stops asking for more after this many catalogue dishes. */
export const ENDLESS_RAIL_MAX = 1000;

type RailState = {
  key: string;
  bites: Bite[];
  pages: Bite[][];
  cursor?: string;
  done: boolean;
};

type EndlessRailOptions = {
  /**
   * Keeps only the catalogue dishes that pass (a need the catalogue cannot be asked for, say).
   * Give `keepKey` with it: a new key starts the row again.
   */
  keep?: (card: CatalogRawDishCard) => boolean;
  keepKey?: string;
};

/**
 * More dishes for a Home rail or See More list: each call to `loadMore` reads the next
 * catalogue page for the same request, appending an immutable chunk onto `pages` so
 * earlier cards never re-sort or jump when new pages arrive.
 *
 * A failed page stops `loadMore` for that request (no retry loop at the row's end), but `retry`
 * reads it again, and so does switching the request off and on.
 */
export function useEndlessDishRail(
  request: Omit<CatalogPageRequest, "cursor" | "limit"> | null,
  options: EndlessRailOptions = {},
) {
  const key = request ? `${JSON.stringify(request)}|${options.keepKey ?? ""}` : null;
  const [state, setState] = useState<RailState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const failedRef = useRef<string | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const keepRef = useRef(options.keep);
  keepRef.current = options.keep;
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    inFlight.current = null;
    setLoadingKey(null);
    // A request switched off and on again gets a fresh try after a failure.
    failedRef.current = null;
    setFailedKey(null);
  }, [key]);

  const readPage = useCallback(() => {
    const current = requestRef.current;
    if (!key || !current || inFlight.current === key) return;
    const prior = stateRef.current?.key === key ? stateRef.current : undefined;
    if (prior?.done || (prior?.bites.length ?? 0) >= ENDLESS_RAIL_MAX) return;
    inFlight.current = key;
    failedRef.current = null;
    setFailedKey(null);
    setLoadingKey(key);
    void getCatalogRawService()
      .listDishes({ ...current, cursor: prior?.cursor, limit: ENDLESS_RAIL_PAGE })
      .then((page) => {
        if (inFlight.current !== key) return;
        const keep = keepRef.current;
        setState((latest) => {
          const base = latest?.key === key ? latest : { key, bites: [], pages: [], done: false };
          const seen = new Set(base.bites.map((bite) => bite.dishId));
          const added = page.items
            .filter((item) => !seen.has(item.id) && (!keep || keep(item)))
            .map((item) => catalogDishToBite(item));
          return {
            key,
            bites: added.length ? [...base.bites, ...added] : base.bites,
            pages: added.length ? [...base.pages, added] : base.pages,
            cursor: page.nextCursor,
            done: !page.nextCursor || page.items.length === 0,
          };
        });
      })
      .catch((error: unknown) => {
        if (inFlight.current !== key) return;
        reportError(error, { surface: "discover_home_endless_rail" });
        // The row keeps what it has; only `retry` (or a new request) reads this page again.
        failedRef.current = key;
        setFailedKey(key);
      })
      .finally(() => {
        if (inFlight.current === key) {
          inFlight.current = null;
          setLoadingKey(null);
        }
      });
  }, [key]);

  /** The next page, as the row nears its end. Stops after a failure until `retry`. */
  const loadMore = useCallback(() => {
    if (failedRef.current === key) return;
    readPage();
  }, [key, readPage]);

  /** The first page only: nothing when the row already has dishes or is reading. */
  const loadFirstPage = useCallback(() => {
    const prior = stateRef.current?.key === key ? stateRef.current : undefined;
    if (prior && (prior.bites.length > 0 || prior.done)) return;
    loadMore();
  }, [key, loadMore]);

  /** Reads the page that failed again. */
  const retry = useCallback(() => {
    if (failedRef.current !== key) return;
    readPage();
  }, [key, readPage]);

  const activeState = state && state.key === key ? state : null;
  const bites = activeState ? activeState.bites : EMPTY;
  const pages = activeState ? activeState.pages : EMPTY_PAGES;
  const hasFailed = Boolean(key && failedKey === key);
  const hasMore =
    Boolean(key) && !activeState?.done && !hasFailed && bites.length < ENDLESS_RAIL_MAX;
  const isLoadingMore = Boolean(key && loadingKey === key);

  return {
    bites,
    pages,
    loadMore,
    loadFirstPage,
    retry,
    isLoadingMore,
    hasMore,
    hasFailed,
    /** The first page has been read (or failed): the row knows whether it has dishes. */
    hasLoaded: Boolean(activeState) || hasFailed,
  };
}

const EMPTY: Bite[] = [];
const EMPTY_PAGES: Bite[][] = [];

/**
 * Keeps page chunks from one or more async endless streams strictly in arrival order,
 * so a late-arriving page from stream B never inserts itself ahead of already-rendered
 * pages from stream A.
 */
export function useStablePageOrder(
  streams: readonly { id: string; pages: readonly (readonly Bite[])[] }[],
  resetKey: string,
): Bite[][] {
  const orderRef = useRef<{ resetKey: string; keys: string[] }>({ resetKey, keys: [] });
  if (orderRef.current.resetKey !== resetKey) {
    orderRef.current = { resetKey, keys: [] };
  }
  const byKey = new Map<string, readonly Bite[]>();
  for (const stream of streams) {
    stream.pages.forEach((page, index) => {
      const pageKey = `${stream.id}:${index}`;
      byKey.set(pageKey, page);
      if (!orderRef.current.keys.includes(pageKey)) {
        orderRef.current.keys.push(pageKey);
      }
    });
  }
  return orderRef.current.keys.flatMap((pageKey) => {
    const page = byKey.get(pageKey);
    return page ? [[...page]] : [];
  });
}
