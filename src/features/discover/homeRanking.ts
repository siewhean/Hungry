/**
 * Pure rules for the dish rails on Home: palate order with a reason line, and one rail per
 * dish. The screen passes the bites and dishes it already holds; nothing here reads a service.
 */
import type { MealSlot } from "@/features/discover/mealTime";
import type { MealPeriod } from "@/features/discover/personalRails";
import { recommendBites, type CoursePolicy } from "@/lib/ai/recommendationEngine";
import { hasPersonalTasteProfile } from "@/lib/ai/tasteEngine";
import type { Bite } from "@/lib/services/types";
import type { TasteCluster } from "@/lib/ai/multiInterestTaste";
import { hasActivePreferenceSignals, type PreferenceStateV3 } from "@/lib/ai/preferenceEngineV3";
import type { SessionIntentSignal } from "@/lib/ai/searchIntentVector";
import type { DishImpressionRecord } from "@/store/useFeedFeedbackStore";
import type { DishDetail, FoodOpenness, TasteVector } from "@/types/domain";

export type TasteOrderOptions = {
  tasteVector: TasteVector;
  preferBuildingId?: string;
  /** The diner's liked dishes: with some, ranking follows their tags too (see rankingBalance). */
  likedDishes?: readonly DishDetail[];
  /** The diner's food openness: how hard liked dishes steer the order, how many new dishes get slots. */
  openness?: FoodOpenness;
  /** Walking distance scales the order (off by default: distance is a geofence only). */
  distanceDecay?: boolean;
  /** Per-session seed for within-band dynamic variety across sessions / refreshes. */
  sessionSeed?: number;
  /** Controls food-first vs tea-time priority over desserts and drinks. */
  coursePolicy?: CoursePolicy;
  /** Dishes already shown in earlier rails so subsequent rails stay diverse. */
  recentlyShownDishIds?: ReadonlySet<string>;
  /** Current meal period for time-of-day context weighting. */
  mealPeriod?: MealPeriod;
  /** Canonical 4-slot Singapore meal period. */
  mealSlot?: MealSlot;
  /** Real-time open state by venue id. */
  openStateByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
  /** Recent 48h rail impressions for cross-session rotation. */
  recentImpressions?: Readonly<Record<string, DishImpressionRecord>>;
  /** Food families the diner opened or saved in the current session. */
  sessionLikedFamilies?: ReadonlySet<string>;
  /** Food families the diner explicitly hid ("Not for me") in the current session. */
  sessionHiddenFamilies?: ReadonlySet<string>;
  /** Multi-interest taste clusters (Pinterest PinnerSage pattern). */
  tasteClusters?: readonly TasteCluster[];
  /** Recent search/click intent signals (24h half-life). */
  sessionIntents?: readonly SessionIntentSignal[];
  /** Dishes snoozed with "Not today". */
  snoozedDishIds?: Readonly<Record<string, number>>;
  /** Hybrid v3 learned preferences & penalty ledger. */
  preferenceStateV3?: PreferenceStateV3;
};

/**
 * The bites in the diner's palate order, each with a one-line reason ("Spicy, the way you like
 * it"). It only reorders: nothing is dropped, because what Home shows is the diner's call (the
 * Dietary and Value chips filter), not the ranking's. Even without a personal palate yet, it still
 * applies meal-time context, 48h impression fatigue, stall/food diversity, and food-first priority.
 */
export function tasteOrderBites(
  bites: readonly Bite[],
  dishById: ReadonlyMap<string, DishDetail>,
  options: TasteOrderOptions,
): { bites: Bite[]; reasons: Map<string, string> } {
  const hasTaste =
    hasPersonalTasteProfile(options.tasteVector) ||
    Boolean(options.preferenceStateV3 && hasActivePreferenceSignals(options.preferenceStateV3));
  const result = recommendBites(bites, dishById, {
    tasteVector: options.tasteVector,
    preferBuildingId: options.preferBuildingId,
    likedDishes: options.likedDishes,
    openness: options.openness,
    enableDistanceDecay: options.distanceDecay ?? false,
    sessionSeed: options.sessionSeed,
    coursePolicy: options.coursePolicy ?? "foodFirst",
    recentlyShownDishIds: options.recentlyShownDishIds,
    mealPeriod: options.mealPeriod,
    mealSlot: options.mealSlot,
    openStateByVenueId: options.openStateByVenueId,
    recentImpressions: options.recentImpressions,
    sessionLikedFamilies: options.sessionLikedFamilies,
    sessionHiddenFamilies: options.sessionHiddenFamilies,
    tasteClusters: options.tasteClusters,
    sessionIntents: options.sessionIntents,
    snoozedDishIds: options.snoozedDishIds,
    preferenceStateV3: options.preferenceStateV3,
    reserveFresh: hasPersonalTasteProfile(options.tasteVector),
  });
  return {
    bites: result.bites,
    reasons: hasTaste ? result.reasons : new Map(),
  };
}

/**
 * Cuts each rail to its size, in on-screen order, without repeating a dish already shown in an
 * earlier rail. A rail the repeats leave thin is left thin, and the screen hides a rail too short
 * to look like one, unless it is marked `keepWhenThin`: the main rail then keeps its dishes
 * (a small area has few) rather than vanish.
 */
export function pickRailsWithoutRepeats(
  rails: readonly { bites: readonly Bite[]; max: number; keepWhenThin?: boolean }[],
  minItems: number,
): Bite[][] {
  const seen = new Set<string>();
  return rails.map(({ bites, max, keepWhenThin }) => {
    const fresh = bites.filter((bite) => !seen.has(bite.dishId));
    const thin = fresh.length < Math.min(minItems, bites.length);
    const shown = (keepWhenThin && thin ? [...bites] : fresh).slice(0, max);
    for (const bite of shown) seen.add(bite.dishId);
    return shown;
  });
}

/**
 * Drops from a rail the dishes another rail on the page already shows, so two rails do not open
 * with the same dishes. When fewer than `minItems` new dishes remain the rail is hidden (empty).
 * A rail that shares nothing with the other one is returned as it is.
 */
export function dropDishesShownElsewhere(
  bites: readonly Bite[],
  shown: readonly Bite[],
  minItems: number,
): Bite[] {
  const shownDishIds = new Set(shown.map((bite) => bite.dishId));
  const fresh = bites.filter((bite) => !shownDishIds.has(bite.dishId));
  if (fresh.length === bites.length) return [...bites];
  return fresh.length >= minItems ? fresh : [];
}
