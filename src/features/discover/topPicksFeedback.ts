import { trackAnalyticsEvent } from "@/lib/analytics";
import { toPreferenceDishInput } from "@/features/discover/topPicksRanker";
import {
  recordHighIntentAction,
  recordNegativeRecommendationSignal,
  recordSlateImpressions,
  setLastOpenedSlateContext,
} from "@/hooks/useImplicitSignalCollector";
import type { DislikeReason } from "@/lib/ai/preferenceEngineV3";
import type { Bite } from "@/lib/services/types";
import { useHomeVarietyStore } from "@/store/useHomeVarietyStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import type { DishDetail, VenueSummary } from "@/types/domain";

const skippedSlateIdsByDish = new Map<string, Set<string>>();
const openedDishIdsInSession = new Set<string>();
const SKIP_DECAY_SLATE_COUNT = 3;

export function resetTopPicksFeedback(): void {
  skippedSlateIdsByDish.clear();
  openedDishIdsInSession.clear();
}

/**
 * Stage 7 exposure tracking: records slate impressions and increments distinct-slate skip counts
 * for dishes not yet opened. Never modifies explicit taste weights.
 */
export function recordTopPicksExposure(
  slateId: string,
  picks: readonly Bite[],
  dishById: ReadonlyMap<string, DishDetail>,
): void {
  if (!slateId || picks.length === 0) return;

  recordSlateImpressions({
    slateId,
    surface: "home",
    items: picks.map((bite, position) => {
      const dish = dishById.get(bite.dishId);
      return {
        dishId: bite.dishId,
        position,
        tasteScore: undefined,
        tasteConfidence: dish?.tasteConfidence,
      };
    }),
  });

  const varietyStore = useHomeVarietyStore.getState();
  for (const bite of picks) {
    if (openedDishIdsInSession.has(bite.dishId)) continue;
    let seen = skippedSlateIdsByDish.get(bite.dishId);
    if (!seen) {
      seen = new Set<string>();
      skippedSlateIdsByDish.set(bite.dishId, seen);
    }
    // Three distinct slates saturate the penalty. Further impressions must
    // not keep increasing the count or retrigger ranking.
    if (seen.size >= SKIP_DECAY_SLATE_COUNT) continue;
    seen.add(slateId);
    if (seen.size >= SKIP_DECAY_SLATE_COUNT) {
      varietyStore.recordRepeatedSkip(bite.dishId, seen.size);
    }
  }
}

/**
 * Curiosity signal ONLY: sets attribution context for downstream actions and clears skip count.
 * Intentionally does NOT treat opening a card as a positive taste preference update.
 */
export function recordTopPickCardOpen(
  slateId: string,
  bite: Bite,
  position: number,
  dish?: DishDetail,
): void {
  openedDishIdsInSession.add(bite.dishId);
  skippedSlateIdsByDish.delete(bite.dishId);
  useHomeVarietyStore.getState().clearRepeatedSkip(bite.dishId);

  setLastOpenedSlateContext({
    slateId,
    surface: "home",
    dishId: bite.dishId,
    position,
    tasteScore: undefined,
    tasteConfidenceTier:
      typeof dish?.tasteConfidence === "number" && dish.tasteConfidence >= 0.7
        ? "verified"
        : typeof dish?.tasteConfidence === "number" && dish.tasteConfidence > 0
          ? "baseline"
          : "untagged",
  });
}

/**
 * Soft session refresh signal: pushes shown picks down this cycle without adding any permanent
 * dislike or food-family penalty.
 */
export function recordTopPicksRefresh(slateId: string, shownIds: readonly string[]): void {
  if (shownIds.length === 0) return;
  useHomeVarietyStore.getState().recordShown(shownIds);
  shownIds.forEach((dishId, position) => {
    recordNegativeRecommendationSignal({
      dishId,
      reason: "not_today",
      surface: "home",
      position,
      slateId,
    });
  });
}

/**
 * Mild positive signal: saving signals potential interest (lower weight than eating or loving).
 */
export function recordDishSaveSignal(
  dish: DishDetail,
  venue?: Pick<VenueSummary, "name" | "buildingName" | "cuisineTags">,
): void {
  recordHighIntentAction({ dishId: dish.id, action: "save", surface: "dish_detail" });
  if (!usePreferenceV3Store.getState().learningEnabled) return;
  usePreferenceV3Store
    .getState()
    .recordFeedback(toPreferenceDishInput(dish, venue), { action: "save" });
}

/**
 * Medium intent signal: requesting directions records intent and schedules a VisitCheckIn prompt.
 * Intentionally does NOT mark the meal as consumed or apply a recency cooldown yet.
 */
export function recordDishDirectionsSignal(dish: DishDetail, venue: VenueSummary): void {
  recordHighIntentAction({ dishId: dish.id, action: "directions_tap", surface: "dish_detail" });
  useVisitCheckInStore.getState().recordDirectionsTap({
    dishId: dish.id,
    venueId: venue.id,
    dishName: dish.name,
    venueName: venue.name,
    tags: dish.tasteTags,
  });
}

/**
 * Strong confirmation signal: user explicitly confirmed eating the meal (Tried / VisitCheckIn).
 * Records recently-eaten timestamp for recency cooldown and applies a moderate positive update.
 */
export function recordDishMealConfirmedSignal(
  dish: DishDetail,
  venue?: Pick<VenueSummary, "name" | "buildingName" | "cuisineTags">,
  now = Date.now(),
): void {
  recordHighIntentAction({ dishId: dish.id, action: "mark_tried", surface: "dish_detail" });
  if (!usePreferenceV3Store.getState().learningEnabled) return;
  useHomeVarietyStore.getState().recordMealEaten(dish.id, now);
  usePreferenceV3Store
    .getState()
    .recordFeedback(toPreferenceDishInput(dish, venue), { action: "like" });
}

/**
 * Strongest explicit preference signal: a submitted review updates V3 strongly for >= 4 or <= 2
 * while leaving neutral 3-star ratings untouched.
 */
export function recordDishReviewSignal(
  dish: DishDetail,
  rating: number,
  venue?: Pick<VenueSummary, "name" | "buildingName" | "cuisineTags">,
): void {
  recordHighIntentAction({ dishId: dish.id, action: "review_submitted", surface: "dish_detail" });
  if (!usePreferenceV3Store.getState().learningEnabled) return;
  if (rating >= 4) {
    usePreferenceV3Store.getState().recordFeedback(toPreferenceDishInput(dish, venue), {
      action: rating >= 5 ? "love" : "like",
    });
  } else if (rating <= 2) {
    usePreferenceV3Store
      .getState()
      .recordFeedback(toPreferenceDishInput(dish, venue), { action: "dislike", reason: "general" });
  }
}

/**
 * Strong negative signal: explicit "Not for me" suppresses the dish and scoped reason/tokens.
 */
export function recordDishExplicitRejectSignal(
  dish: DishDetail,
  reason: DislikeReason,
  avoidTokens?: string[],
  venue?: Pick<VenueSummary, "name" | "buildingName" | "cuisineTags">,
  slot?: string,
  now = Date.now(),
): void {
  if (reason === "already_eaten_recently") {
    useHomeVarietyStore.getState().recordMealEaten(dish.id, now);
  }
  usePreferenceV3Store.getState().recordFeedback(toPreferenceDishInput(dish, venue), {
    action: "dislike",
    reason,
    avoidTokens,
    slot,
  });
  recordNegativeRecommendationSignal({
    dishId: dish.id,
    reason: "not_for_me",
    surface: "dish_detail",
  });
  trackAnalyticsEvent("top_picks_rejection_reason", {
    reason,
    slot: slot ?? "unknown",
  });
}

export function recordTopPicksDecisionTime(
  elapsedMs: number,
  slot: string,
  pickedRank: number,
): void {
  trackAnalyticsEvent("top_picks_decision_time", {
    elapsed_ms: Math.max(0, Math.round(elapsedMs)),
    slot,
    picked_rank: pickedRank,
  });
}

export function recordFirstThreeSelection(dishId: string, position: number, slot: string): void {
  trackAnalyticsEvent("top_picks_first_three_selected", {
    dish_id: dishId,
    position,
    slot,
  });
}
