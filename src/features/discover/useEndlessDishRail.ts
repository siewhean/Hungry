import { useCallback, useEffect, useRef, useState } from "react";

import { catalogDishToBite } from "@/features/discover/catalogDishBite";
import type { CatalogPageRequest } from "@/lib/services/catalog";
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
  /** The last page could not be read; `retry` asks for it again. */
  failed?: boolean;
};

/**
 * More dishes for a Home rail or See More list: each call to `loadMore` reads the next
 * catalogue page for the same request, appending an immutable chunk onto `pages` so
 * earlier cards never re-sort or jump when new pages arrive.
 */
export function useEndlessDishRail(request: Omit<CatalogPageRequest, "cursor" | "limit"> | null) {
  const key = request ? JSON.stringify(request) : null;
  const [state, setState] = useState<RailState | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const inFlight = useRef<string | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    inFlight.current = null;
    setLoadingKey(null);
  }, [key]);

  const loadMore = useCallback(() => {
    const current = requestRef.current;
    if (!key || !current || inFlight.current === key) return;
    const prior = stateRef.current?.key === key ? stateRef.current : undefined;
    if (prior?.done || (prior?.bites.length ?? 0) >= ENDLESS_RAIL_MAX) return;
    inFlight.current = key;
    setLoadingKey(key);
    void getCatalogRawService()
      .listDishes({ ...current, cursor: prior?.cursor, limit: ENDLESS_RAIL_PAGE })
      .then((page) => {
        if (inFlight.current !== key) return;
        setState((latest) => {
          const base = latest?.key === key ? latest : { key, bites: [], pages: [], done: false };
          const seen = new Set(base.bites.map((bite) => bite.dishId));
          const added = page.items
            .filter((item) => !seen.has(item.id))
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
        reportError(error, { surface: "discover_home_endless_rail" });
        // Stop here: the rail keeps what it has instead of retrying in a loop.
        setState((latest) =>
          latest?.key === key
            ? { ...latest, done: true, failed: true }
            : { key, bites: [], pages: [], done: true, failed: true },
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
    const reopened = { ...prior, done: false, failed: false };
    stateRef.current = reopened;
    setState(reopened);
    loadMore();
  }, [key, loadMore]);

  const activeState = state && state.key === key ? state : null;
  const bites = activeState ? activeState.bites : EMPTY;
  const pages = activeState ? activeState.pages : EMPTY_PAGES;
  const hasMore = Boolean(key) && !activeState?.done && bites.length < ENDLESS_RAIL_MAX;
  const isLoadingMore = Boolean(key && loadingKey === key);

  const hasFailed = Boolean(activeState?.failed);

  return { bites, pages, loadMore, isLoadingMore, hasMore, hasFailed, retry };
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
