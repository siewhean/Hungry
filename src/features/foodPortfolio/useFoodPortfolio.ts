import { useCallback, useEffect, useRef, useState } from "react";

import {
  FOOD_PORTFOLIO_DIARY_PAGE_SIZE,
  loadPortfolioDiaryPage,
  loadPortfolioStalls,
  mergeDiaryEntries,
} from "@/features/foodPortfolio/foodPortfolioLoaders";
import { refreshFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { FoodPortfolioStall, PortfolioDiaryEntry } from "@/lib/services/types";

type LoadState = "loading" | "loaded" | "failed";

export interface FoodPortfolioState {
  /** Every entry, newest first; the owner's include Only me entries. */
  entries: PortfolioDiaryEntry[];
  entriesState: LoadState;
  hasMoreEntries: boolean;
  isLoadingMore: boolean;
  stalls: FoodPortfolioStall[];
  stallsState: LoadState;
  loadMore: () => void;
  retry: () => void;
  /**
   * The owner makes one entry Public or Only me (which also takes it out of its ranking).
   * Resolves false when the server refused (already reported).
   */
  setVisibility: (entry: PortfolioDiaryEntry, visibility: "public" | "private") => Promise<boolean>;
}

/**
 * Every mounted portfolio, so a change on the ranking page also refreshes the profile under it
 * (and the other way round) when both show the same person.
 */
const mountedPortfolios = new Set<{ userId: string | undefined; refresh: () => void }>();

/**
 * Everything one Food Portfolio shows: the diary (paged) and the stalls. Each read fails on its own, so a failed stalls read keeps the diary.
 * `reloadKey` refetches (the owner's diary after a post is published or deleted).
 */
export function useFoodPortfolio(
  userId: string | undefined,
  enabled: boolean,
  reloadKey: number = 0,
): FoodPortfolioState {
  const [entries, setEntries] = useState<PortfolioDiaryEntry[]>([]);
  const [entriesState, setEntriesState] = useState<LoadState>("loading");
  const [hasMoreEntries, setHasMoreEntries] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [stalls, setStalls] = useState<FoodPortfolioStall[]>([]);
  const [stallsState, setStallsState] = useState<LoadState>("loading");
  const [retryKey, setRetryKey] = useState(0);
  /** Goes up with every first page asked for, so an answer from before it is dropped. */
  const readRef = useRef(0);
  /** Goes up with every visibility saved here, so a read that started before it is asked again. */
  const writesRef = useRef(0);
  const activeUserRef = useRef(userId);
  activeUserRef.current = userId;
  const mountedRef = useRef({
    userId,
    refresh: () => {
      setRetryKey((key) => key + 1);
    },
  });
  mountedRef.current.userId = userId;

  useEffect(() => {
    const mounted = mountedRef.current;
    mountedPortfolios.add(mounted);
    return () => {
      mountedPortfolios.delete(mounted);
    };
  }, []);

  useEffect(() => {
    if (!userId || !enabled) return;
    let isActive = true;
    readRef.current += 1;
    setEntriesState("loading");
    setStallsState("loading");

    const writes = writesRef.current;
    void loadPortfolioDiaryPage(userId).then((rows) => {
      if (!isActive) return;
      if (writesRef.current !== writes) {
        setRetryKey((key) => key + 1);
        return;
      }
      if (!rows) {
        setEntriesState("failed");
        return;
      }
      setEntries(rows);
      setHasMoreEntries(rows.length === FOOD_PORTFOLIO_DIARY_PAGE_SIZE);
      setEntriesState("loaded");
    });
    void loadPortfolioStalls(userId).then((rows) => {
      if (!isActive) return;
      setStalls(rows ?? []);
      setStallsState(rows ? "loaded" : "failed");
    });

    return () => {
      isActive = false;
    };
  }, [enabled, reloadKey, retryKey, userId]);

  const loadMore = useCallback(() => {
    if (!userId || isLoadingMore || !hasMoreEntries) return;
    setIsLoadingMore(true);
    const read = readRef.current;
    void loadPortfolioDiaryPage(userId, entries.at(-1))
      .then((rows) => {
        if (!rows || activeUserRef.current !== userId || readRef.current !== read) return;
        setEntries((current) => mergeDiaryEntries(current, rows));
        setHasMoreEntries(rows.length === FOOD_PORTFOLIO_DIARY_PAGE_SIZE);
      })
      .finally(() => setIsLoadingMore(false));
  }, [entries, hasMoreEntries, isLoadingMore, userId]);

  const retry = useCallback(() => setRetryKey((key) => key + 1), []);

  const setVisibility = useCallback(
    async (entry: PortfolioDiaryEntry, visibility: "public" | "private") => {
      const postId = entry.post.id;
      try {
        await getHungryService().foodPortfolio.setEntryVisibility(postId, visibility);
        setEntries((current) =>
          current.map((item) =>
            item.post.id === postId
              ? { ...item, visibility, pickKinds: visibility === "private" ? [] : item.pickKinds }
              : item,
          ),
        );
        writesRef.current += 1;
        for (const other of mountedPortfolios) {
          if (other !== mountedRef.current && other.userId === activeUserRef.current) {
            other.refresh();
          }
        }
        refreshFoodRankings();
        return true;
      } catch (error) {
        reportError(error, { screen: "FoodPortfolio", action: `entry_${visibility}` });
        return false;
      }
    },
    [],
  );

  return {
    entries,
    entriesState,
    hasMoreEntries,
    isLoadingMore,
    stalls,
    stallsState,
    loadMore,
    retry,
    setVisibility,
  };
}
