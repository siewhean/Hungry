import { useCallback, useEffect, useMemo, useState } from "react";

import {
  collectSearchNameIds,
  searchSaved,
  type SavedSearchResults,
} from "@/features/saved/savedSearch";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { SavedDishCard } from "@/lib/services/types";
import type { Portfolio, PortfolioItem, Review, VenueSummary } from "@/types/domain";

/** Wait for the diner to stop typing before searching. */
export const SAVED_SEARCH_DEBOUNCE_MS = 250;

export type SavedSearchState = {
  /** The query the results are for (trimmed); empty means no search is active. */
  query: string;
  status: "idle" | "loading" | "ready" | "error";
  results: SavedSearchResults;
  retry: () => void;
};

const EMPTY: SavedSearchResults = { dishes: [], stalls: [], lists: [], reviews: [], total: 0 };

type SearchContext = {
  key: string;
  status: Exclude<SavedSearchState["status"], "idle">;
  reviews: Review[];
  itemsByList: Record<string, PortfolioItem[]>;
  names: Map<string, string>;
};

type Props = {
  /** What the diner typed; the hook debounces it. */
  rawQuery: string;
  userId: string;
  dishes: readonly SavedDishCard[];
  stalls: readonly VenueSummary[];
  lists: readonly Portfolio[];
};

/**
 * Search saved dishes, stalls, owned lists and up to 200 recent reviews.
 * Load reviews and list items in batches, then name their items in one detail read.
 * Changes to the active query filter the data already in memory.
 */
export function useSavedSearch({
  rawQuery,
  userId,
  dishes,
  stalls,
  lists,
}: Props): SavedSearchState {
  const [query, setQuery] = useState("");
  useEffect(() => {
    const trimmed = rawQuery.trim();
    if (trimmed === "") {
      setQuery("");
      return undefined;
    }
    const timer = setTimeout(() => setQuery(trimmed), SAVED_SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [rawQuery]);

  const [attempt, setAttempt] = useState(0);
  const [loadedContext, setLoadedContext] = useState<SearchContext | null>(null);
  const retry = useCallback(() => setAttempt((previous) => previous + 1), []);
  const active = query !== "";
  const ownLists = useMemo(() => lists.filter((list) => list.ownerId === userId), [lists, userId]);
  const listKey = ownLists.map((list) => list.id).join(",");
  const contextKey = JSON.stringify([userId, listKey, attempt]);
  const context = loadedContext?.key === contextKey ? loadedContext : undefined;

  useEffect(() => {
    if (!active) return undefined;
    let current = true;

    async function loadContext() {
      const service = getHungryService();
      let next: SearchContext = {
        key: contextKey,
        status: "loading",
        reviews: [],
        itemsByList: {},
        names: new Map(),
      };
      let action = "load_saved_search";
      setLoadedContext(next);

      try {
        const listIds = listKey ? listKey.split(",") : [];
        const [reviewRead, listRead] = await Promise.allSettled([
          service.reviews.getUserReviews(userId, { limit: 200, offset: 0 }),
          listIds.length ? service.portfolio.getPortfolioItemsForPortfolios(listIds) : {},
        ]);
        if (!current) return;
        const reviews = reviewRead.status === "fulfilled" ? reviewRead.value : [];
        const itemsByList = listRead.status === "fulfilled" ? listRead.value : {};
        const partial = reviewRead.status === "rejected" || listRead.status === "rejected";
        for (const read of [reviewRead, listRead]) {
          if (read.status === "rejected")
            reportError(read.reason, { screen: "Favourites", action });
        }
        next = { ...next, reviews, itemsByList };
        setLoadedContext(next);

        const lists = listIds.map((id) => ({ id }));
        const wanted = collectSearchNameIds({ lists, itemsByList, reviews });
        if (wanted.dishIds.length || wanted.stallIds.length) {
          action = "load_saved_search_names";
          const rows = await service.discovery.getItemDetails(wanted);
          if (!current) return;
          const names = new Map<string, string>();
          for (const row of rows) {
            if (!row.name) continue;
            if (row.dishId) names.set(`dish:${row.dishId}`, row.name);
            else if (row.stallId) names.set(`stall:${row.stallId}`, row.name);
          }
          next = { ...next, names };
        }
        setLoadedContext({ ...next, status: partial ? "error" : "ready" });
      } catch (error) {
        reportError(error, { screen: "Favourites", action });
        if (current) setLoadedContext({ ...next, status: "error" });
      }
    }

    void loadContext();
    return () => {
      current = false;
    };
  }, [active, contextKey, listKey, userId]);

  const results = useMemo(
    () =>
      active
        ? searchSaved({
            query,
            dishes,
            stalls,
            lists: ownLists,
            itemsByList: context?.itemsByList ?? {},
            reviews: context?.reviews ?? [],
            getName: (type, id) => context?.names.get(`${type}:${id}`),
          })
        : EMPTY,
    [active, context, dishes, ownLists, query, stalls],
  );

  return { query, status: active ? (context?.status ?? "loading") : "idle", results, retry };
}
