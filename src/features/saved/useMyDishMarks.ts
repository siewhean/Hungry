import { useEffect, useMemo, useState } from "react";

import type { MedalPlace } from "@/components/ui/Medal";
import { useFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import type { FoodPortfolioRankings } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";

/** What you thought of a dish: the stars you gave it, and its medal in your Food Portfolio. */
export type DishMarks = { rating?: number; medal?: MedalPlace };

type OwnRatings = { ratings: Record<string, number>; readStartedAt: number };
type ReviewEntries = Record<string, { rating: number; createdAt: string }>;

/**
 * Your stars by dish. The server's answer counts, except for a review posted from this phone
 * after it was asked for. Until it answers, what this phone remembers is shown.
 */
export function mergeOwnRatings(
  server: OwnRatings | undefined,
  entries: ReviewEntries,
): Record<string, number> {
  const local = Object.entries(entries)
    .filter(([, entry]) => !server || Date.parse(entry.createdAt) >= server.readStartedAt)
    .map(([dishId, entry]) => [dishId, entry.rating] as const);
  return { ...server?.ratings, ...Object.fromEntries(local) };
}

/** Gold, silver and bronze by dish, over every food you ranked; the better medal wins. */
export function medalsByDish(
  rankings: Pick<FoodPortfolioRankings, "foods"> | undefined,
): Record<string, MedalPlace> {
  const medals: Record<string, MedalPlace> = {};
  for (const { top } of rankings?.foods ?? []) {
    for (const { place, post } of top) {
      const { dishId } = post;
      if (!dishId || place < 1 || place > 3) continue;
      if (!medals[dishId] || place < medals[dishId]) medals[dishId] = place as MedalPlace;
    }
  }
  return medals;
}

/** Your own stars and medals, for the Tried list. Read once per account, when first shown. */
export function useMyDishMarks(
  userId: string | undefined,
  enabled: boolean,
): (dishId: string) => DishMarks {
  const entries = useProfileStore((state) => state.reviewEntries);
  const { data: rankings } = useFoodRankings(userId, enabled);
  const [server, setServer] = useState<OwnRatings>();

  useEffect(() => {
    setServer(undefined);
    if (!enabled || !userId || getServiceProvider().mode === "mock") return undefined;
    let isActive = true;
    const readStartedAt = Date.now();
    getHungryService()
      .reviews.getMyRatings()
      .then((ratings) => {
        if (isActive) setServer({ ratings, readStartedAt });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "Favourites", action: "load_own_ratings" });
      });
    return () => {
      isActive = false;
    };
  }, [enabled, userId]);

  const ratings = useMemo(() => mergeOwnRatings(server, entries), [entries, server]);
  const medals = useMemo(() => medalsByDish(rankings), [rankings]);
  return (dishId) => ({ rating: ratings[dishId], medal: medals[dishId] });
}
