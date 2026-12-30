import { useCallback, useEffect, useRef, useState } from "react";

import { foodWords } from "@/features/foodRanking/foodRanking";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { FoodPortfolioRankings, FoodRanking } from "@/lib/services/types";

export type RankingReadState = "loading" | "loaded" | "failed";

export interface RankingRead<T> {
  /** The last value read; kept while it is read again and after a failed refresh. */
  data: T | undefined;
  state: RankingReadState;
  /** When `data` was asked for, so a like made since is not undone by it. */
  readStartedAt: number;
  refresh: () => void;
}

/** Every mounted read, so a saved ranking also refreshes the pages under the editor. */
const mountedReads = new Set<() => void>();

/** Call after your own ranking, styles or default view changed. */
export function refreshFoodRankings(): void {
  mountedReads.forEach((refresh) => refresh());
}

function useRankingRead<T>(key: string, action: string, load: () => Promise<T>): RankingRead<T> {
  const [reloadKey, setReloadKey] = useState(0);
  const [read, setRead] = useState<Omit<RankingRead<T>, "refresh">>({
    data: undefined,
    state: "loading",
    readStartedAt: 0,
  });
  const loadRef = useRef(load);
  loadRef.current = load;
  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  useEffect(() => {
    mountedReads.add(refresh);
    return () => {
      mountedReads.delete(refresh);
    };
  }, [refresh]);

  useEffect(() => {
    if (!key) return undefined;
    let isActive = true;
    const readStartedAt = Date.now();
    setRead((current) => ({ ...current, state: "loading" }));
    loadRef
      .current()
      .then((data) => {
        if (isActive) setRead({ data, state: "loaded", readStartedAt });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "FoodRanking", action });
        if (isActive) setRead((current) => ({ ...current, state: "failed" }));
      });
    return () => {
      isActive = false;
    };
  }, [action, key, reloadKey]);

  return { ...read, refresh };
}

/** Every food someone has ranked, their styles and default view. */
export function useFoodRankings(
  userId: string | undefined,
  enabled: boolean = true,
): RankingRead<FoodPortfolioRankings> {
  return useRankingRead(enabled && userId ? userId : "", "load_foods", () =>
    getHungryService().foodRanking.listFoods(userId ?? ""),
  );
}

/** One food's ranking. */
export function useFoodRanking(userId: string, foodType: string): RankingRead<FoodRanking> {
  return useRankingRead(`${userId}:${foodWords(foodType)}`, "load_food", () =>
    getHungryService().foodRanking.getRanking(userId, foodType),
  );
}
