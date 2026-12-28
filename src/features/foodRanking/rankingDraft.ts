// What the owner is editing in one food: the order, the advice and tips, and one style's values.

import type {
  FoodRankingAdvice,
  FoodRankingItemInput,
  FoodRankingStyle,
  FoodRankingStyleValue,
  RankedDish,
} from "@/lib/services/types";
import { styleValueOf } from "./foodRanking";

export interface DishNote {
  advice?: FoodRankingAdvice;
  tip?: string;
}

export interface RankingDraft {
  /** Post ids in the order edited here: the ranking, or a style that is placed by hand. */
  order: string[];
  notes: Record<string, DishNote>;
  scores: Record<string, number[]>;
  groups: Record<string, number>;
}

export function draftFrom(dishes: readonly RankedDish[], style?: FoodRankingStyle): RankingDraft {
  const draft: RankingDraft = {
    order: dishes.map((dish) => dish.post.id),
    notes: {},
    scores: {},
    groups: {},
  };
  for (const { post, advice, tip } of dishes) {
    if (advice || tip) draft.notes[post.id] = { advice, tip };
  }
  if (!style) return draft;
  const valueOf = (dish: RankedDish) => styleValueOf(dish, style.id);
  if (style.method === "order") {
    draft.order = dishes
      .filter((dish) => valueOf(dish)?.position !== undefined)
      .sort((a, b) => (valueOf(a)?.position ?? 0) - (valueOf(b)?.position ?? 0))
      .map((dish) => dish.post.id);
  }
  for (const dish of dishes) {
    const value = valueOf(dish);
    if (value?.scores) draft.scores[dish.post.id] = value.scores;
    if (value?.group !== undefined) draft.groups[dish.post.id] = value.group;
  }
  return draft;
}

/** What save_food_ranking gets: every dish in order, with its advice and tip kept. */
export function rankingItems(draft: RankingDraft): FoodRankingItemInput[] {
  return draft.order.map((postId) => ({
    postId,
    advice: draft.notes[postId]?.advice,
    tip: draft.notes[postId]?.tip?.trim() || undefined,
  }));
}

/** What save_food_ranking_style_values gets: only dishes with a value. */
export function styleItems(
  draft: RankingDraft,
  style: FoodRankingStyle,
): ({ postId: string } & Omit<FoodRankingStyleValue, "styleId">)[] {
  if (style.method === "order") {
    return draft.order.map((postId, index) => ({ postId, position: index + 1 }));
  }
  if (style.method === "groups") {
    return Object.entries(draft.groups).map(([postId, group]) => ({ postId, group }));
  }
  return Object.entries(draft.scores)
    .filter(([, scores]) => scores.some((score) => score > 0))
    .map(([postId, scores]) => ({
      postId,
      // One score for each label, also for a label added since.
      scores: style.labels.map((_, index) => scores[index] ?? 0),
    }));
}

/** Tapping the score a label already has clears it. */
export function withScore(
  scores: readonly number[] | undefined,
  labels: number,
  index: number,
  score: number,
): number[] {
  const next = Array.from({ length: labels }, (_, at) => scores?.[at] ?? 0);
  next[index] = next[index] === score ? 0 : score;
  return next;
}
