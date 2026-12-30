// After a dish is posted: whether it can get a medal, and the ranking with the medal given.

import { getHungryService } from "@/lib/services/serviceProvider";
import type { FoodRankingItemInput, RankedDish } from "@/lib/services/types";
import type { MedalPlace } from "@/components/ui/Medal";
import { MAX_RANKED_DISHES } from "./foodRanking";
import { draftFrom, rankingItems } from "./rankingDraft";
import { loadDishesOfFood } from "./dishesOfFood";

/** With one or two dishes of a food there is nothing to compare yet. */
export const MIN_DISHES_FOR_MEDAL = 3;

export interface MedalOffer {
  /** How many different dishes of this food have been posted, this one included. */
  count: number;
  /** The ranking as it is now, best first. */
  ranked: RankedDish[];
  dishId?: string;
}

/** Null when it is too early to ask, or the entry is not there to rank. */
export async function loadMedalOffer(
  userId: string,
  foodType: string,
  postId: string,
): Promise<MedalOffer | null> {
  const [entries, ranking] = await Promise.all([
    loadDishesOfFood(userId, foodType),
    getHungryService().foodRanking.getRanking(userId, foodType),
  ]);
  const posted = entries.find((entry) => entry.post.id === postId);
  if (!posted) return null;
  const count = new Set(entries.map(({ post }) => post.dishId ?? post.id)).size;
  if (count < MIN_DISHES_FOR_MEDAL) return null;
  return { count, ranked: ranking.dishes, dishId: posted.post.dishId };
}

/**
 * The ranking with this dish on `place`; the dish that held it, and those after it, move down one.
 * An older entry of the same dish makes way. Null when a better medal is still free, as a silver
 * with no gold would become the gold.
 */
export function rankingWithMedal(
  offer: MedalOffer,
  postId: string,
  place: MedalPlace,
): FoodRankingItemInput[] | null {
  const others = rankingItems(
    draftFrom(
      offer.ranked.filter(
        ({ post }) => post.id !== postId && !(offer.dishId && post.dishId === offer.dishId),
      ),
    ),
  );
  if (others.length < place - 1) return null;
  others.splice(place - 1, 0, { postId });
  return others.slice(0, MAX_RANKED_DISHES);
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(value: number): string {
  const lastTwo = value % 100;
  const suffix =
    lastTwo >= 11 && lastTwo <= 13 ? "th" : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${value}${suffix}`;
}
