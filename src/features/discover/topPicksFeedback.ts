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

export const TOP_PICK_DWELL_MS = 2000;

const skippedRefreshIdsByDish = new Map<string, Set<string>>();
const openedDishIdsInSession = new Set<string>();
const impressedSlateDishKeys = new Set<string>();
const SKIP_DECAY_SLATE_COUNT = 3;

export type UserTenureBucket = "new_no_quiz" | "quiz_only" | "established";

export function resetTopPicksFeedback(): void {
  skippedRefreshIdsByDish.clear();
  openedDishIdsInSession.clear();
  impressedSlateDishKeys.clear();
}

/**
 * Valid per-dish 2s dwell impression. NEVER applies a dislike or repeated-skip penalty on its own;
 * merely viewing Home or leaving Home without tapping a card is not negative feedback.
 */
export function recordTopPickDishImpression(
  slateId: string,
  bite: Bite,
  position: number,
  dish?: DishDetail,
): boolean {
  if (!slateId || !bite.dishId) return false;
  const key = `${slateId}:${bite.dishId}`;
  if (impressedSlateDishKeys.has(key)) return false;
  impressedSlateDishKeys.add(key);

  recordSlateImpressions({
    slateId,
    surface: "home",
    items: [
      {
        dishId: bite.dishId,
        position,
        tasteScore: undefined,
        tasteConfidence: dish?.tasteConfidence,
      },
    ],
  });
  return true;
}

/**
 * Impression-only batch helper (preserves compatibility without penalising passive loads).
 */
export function recordTopPicksExposure(
  slateId: string,
  picks: readonly Bite[],
  dishById: ReadonlyMap<string, DishDetail>,
): void {
  if (!slateId || picks.length === 0) return;
  picks.forEach((bite, position) => {
    recordTopPickDishImpression(slateId, bite, position, dishById.get(bite.dishId));
  });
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
  skippedRefreshIdsByDish.delete(bite.dishId);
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
 * Explicit refresh signal: pushes viewed picks down this cycle and applies a weak negative
 * repeated-skip signal ONLY for dishes the user actually viewed and refreshed past 3 times.
 * Never creates a permanent dislike or food-family penalty.
 */
export function recordTopPicksRefresh(slateId: string, viewedDishIds: readonly string[]): void {
  if (viewedDishIds.length === 0) return;
  const varietyStore = useHomeVarietyStore.getState();
  varietyStore.recordShown(viewedDishIds);
  viewedDishIds.forEach((dishId, position) => {
    recordNegativeRecommendationSignal({
      dishId,
      reason: "not_today",
      surface: "home",
      position,
      slateId,
    });
    if (openedDishIdsInSession.has(dishId)) return;
    let seen = skippedRefreshIdsByDish.get(dishId);
    if (!seen) {
      seen = new Set<string>();
      skippedRefreshIdsByDish.set(dishId, seen);
    }
    if (seen.size >= SKIP_DECAY_SLATE_COUNT) return;
    seen.add(slateId);
    if (seen.size >= SKIP_DECAY_SLATE_COUNT) {
      varietyStore.recordRepeatedSkip(dishId, seen.size);
    }
  });
}

export function recordTopPicksRefreshCycle(params: {
  slot: string;
  refreshCount: number;
  viewedCount: number;
  userTenureBucket: UserTenureBucket;
  cuisineDiversityCount: number;
}): void {
  trackAnalyticsEvent("top_picks_refresh_cycle", {
    slot: params.slot,
    refresh_count: Math.max(1, Math.round(params.refreshCount)),
    viewed_count: Math.max(0, Math.round(params.viewedCount)),
    user_tenure_bucket: params.userTenureBucket,
    cuisine_diversity_count: Math.max(0, Math.round(params.cuisineDiversityCount)),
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
