import { getExperimentVariant } from "@/lib/experiments/experiments";
import { filterSafeDishes } from "@/lib/ai/dietaryGate";
import { hasPersonalTasteProfile, tasteMatchPercent } from "@/lib/ai/tasteEngine";
import { multiInterestTasteMatch, type TasteCluster } from "@/lib/ai/multiInterestTaste";
import { tasteWeight } from "@/lib/ai/tasteTrust";
import { classifyMealCourse, mealCourseScoreAdjustment } from "@/features/discover/dishCourse";
import {
  getCurrentMealSlot,
  mealSlotScoreBonus,
  type MealSlot,
} from "@/features/discover/mealTime";
import { getClosureLabel, isClosureActive } from "@/features/merchant/closure";
import { getScheduleOpenState, hasWeeklyHours } from "@/utils/openingSchedule";
import { getSingaporeMinutes, getVenueOpenState, type OpenState } from "@/utils/operatingHours";
import type { DietaryFlag, DishDetail, TasteVector, VenueSummary } from "@/types/domain";

/** Decide for Me starts at the first radius and widens one step at a time. */
export const DECIDE_RADIUS_STEPS_METERS = [500, 1000, 2000, 4000];
/** 0.5 km held too few stalls in the suburbs; the diner can narrow or widen it on the result. */
export const DECIDE_INITIAL_RADIUS_METERS = DECIDE_RADIUS_STEPS_METERS[1];

/** The first radius for this diner: 1 km, or 0.5 km in the control arm of decide_initial_radius_v1. */
export function decideInitialRadiusMeters(options: { expose?: boolean } = {}): number {
  return getExperimentVariant("decide_initial_radius_v1", options) === "control"
    ? DECIDE_RADIUS_STEPS_METERS[0]
    : DECIDE_INITIAL_RADIUS_METERS;
}

/** Picks within this many match points are "the same quality"; the food-history mix may swap them. */
export const DECIDE_SCORE_BAND = 5;

/** A dish with no taste to go on scores as an average match, or by its rating once reviewed. */
const NO_TASTE_SCORE = 50;

/**
 * 0 to 100: the taste match, weighted by how far the dish's tags are trusted (tasteTrust). A
 * verified dish scores its match; an estimate (the menu workbook's baseline) is pulled toward
 * its rating, or the middle, by its lack of confidence; an unknown taste scores by rating alone.
 */
export function decideTasteScore(
  tasteVector: TasteVector,
  dish: Pick<DishDetail, "tasteVector" | "tasteConfidence" | "rating" | "reviewCount">,
  options?: { clusters?: readonly TasteCluster[]; mealSlot?: MealSlot; nowMs?: number },
): number {
  const weight = tasteWeight(dish);
  const fallback =
    dish.reviewCount > 0 ? 48 + Math.min(10, (dish.rating / 5) * 10) : NO_TASTE_SCORE;
  if (weight === 0) return fallback;
  const effWeight = weight >= 0.7 ? Math.pow(weight, 0.7) : Math.min(0.45, weight * 1.15);
  const fit =
    options?.clusters && options.clusters.length > 0
      ? multiInterestTasteMatch({
          baseVector: tasteVector,
          clusters: options.clusters,
          mealSlot: options.mealSlot,
          dishVector: dish.tasteVector,
          nowMs: options.nowMs,
        })
      : tasteMatchPercent(tasteVector, dish.tasteVector);
  return effWeight * fit + (1 - effWeight) * fallback;
}

/**
 * Dishes ranked by the trust-weighted match (`decideTasteScore`), nearest then best rated
 * breaking ties. A diner without a trusted taste profile sees "Popular nearby" instead of a
 * number, so those picks rank by rating, then distance. The budget is a preference, not a rule.
 */
export function rankDecideCandidates(
  dishes: DishDetail[],
  options: {
    tasteVector: TasteVector;
    dietaryFlags: DietaryFlag[];
    radiusMeters: number;
    maxDishBudget?: number;
    /** Defaults to "the vector differs from the all-5s guest default". */
    hasTasteProfile?: boolean;
    /** Home only: changes the score used for the order (history and rating), never the filters. */
    adjustScore?: (dish: DishDetail, score: number) => number;
    /** Active 4-slot Singapore meal period for meal-time & main-meal priority. */
    mealSlot?: MealSlot;
  },
): DishDetail[] {
  const activeSlot = options.mealSlot ?? getCurrentMealSlot();
  const hasTasteProfile = options.hasTasteProfile ?? hasPersonalTasteProfile(options.tasteVector);
  const baseScoreOf = (dish: DishDetail) =>
    hasTasteProfile
      ? decideTasteScore(options.tasteVector, dish)
      : dish.reviewCount > 0
        ? dish.rating
        : 0;
  const scoreOf = (dish: DishDetail) => {
    const base =
      options.adjustScore && hasTasteProfile
        ? options.adjustScore(dish, baseScoreOf(dish))
        : baseScoreOf(dish);
    const biteLike = {
      dishName: dish.name,
      venueName: dish.venueName,
      course: dish.course,
      foodTypeTag: dish.foodTypeTag,
      foodCategory: dish.foodCategory,
      cuisineTags: dish.cuisineTags,
    };
    return (
      base +
      mealCourseScoreAdjustment(classifyMealCourse(biteLike, dish), activeSlot) +
      mealSlotScoreBonus(biteLike, dish, activeSlot)
    );
  };
  const ranked = filterSafeDishes(dishes, options.dietaryFlags)
    .filter((dish) => dish.distanceMeters <= options.radiusMeters)
    .map((dish) => ({ dish, score: scoreOf(dish) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.dish.distanceMeters - b.dish.distanceMeters ||
        b.dish.rating - a.dish.rating,
    )
    .map(({ dish }) => dish);
  if (options.maxDishBudget === undefined) return ranked;
  const budget = options.maxDishBudget;
  const withinBudget = ranked.filter((dish) => dish.price <= budget);
  return withinBudget.length ? withinBudget : ranked;
}

/** No single building takes more than this share of the ranked picks before the rest get a turn. */
export const DECIDE_BUILDING_SHARE = 0.4;

/**
 * Picks keep their order, but a building (a mall the diner stands in, say) holds at most
 * `share` of the list ahead of everything else; its extra picks go after the other buildings'
 * picks, not away. With one building there is nothing to spread.
 */
export function spreadAcrossBuildings(
  dishes: DishDetail[],
  share: number = DECIDE_BUILDING_SHARE,
): DishDetail[] {
  if (new Set(dishes.map((dish) => dish.buildingId)).size < 2) return dishes;
  const cap = Math.max(5, Math.ceil(dishes.length * share));
  const counts = new Map<string, number>();
  const kept: DishDetail[] = [];
  const deferred: DishDetail[] = [];
  for (const dish of dishes) {
    const taken = counts.get(dish.buildingId) ?? 0;
    if (taken < cap) {
      counts.set(dish.buildingId, taken + 1);
      kept.push(dish);
    } else {
      deferred.push(dish);
    }
  }
  return [...kept, ...deferred];
}

/**
 * Keeps a re-ordered list (the food-history mix) from putting a dish above one that matches more
 * than `band` points better: stable sort by score band, so only near-equal picks can swap.
 */
export function keepScoreOrder(
  dishes: DishDetail[],
  scoreOf: (dish: DishDetail) => number,
  band: number = DECIDE_SCORE_BAND,
): DishDetail[] {
  return dishes
    .map((dish, index) => ({ dish, index, tier: Math.floor(scoreOf(dish) / band) }))
    .sort((a, b) => b.tier - a.tier || a.index - b.index)
    .map(({ dish }) => dish);
}

/**
 * Open now in Singapore time, the stall page's rule: a merchant's weekly schedule wins over
 * listed hours. Used by Decide for Me and the zoomed-in map so they agree.
 */
export function getVenueOpenStateNow(venue: VenueSummary, now: Date = new Date()): OpenState {
  // A merchant's "Closed today" / "Reopens 3 Nov" beats the schedule and the stored flag.
  if (isClosureActive(venue.closedUntil, now)) {
    return { status: "closed", detail: getClosureLabel(venue.closedUntil, now) };
  }
  return hasWeeklyHours(venue.openingSchedule)
    ? getScheduleOpenState(venue.openingSchedule, venue.isOpen, now)
    : getVenueOpenState(venue.operatingHours, venue.isOpen, now);
}

/** Open now as a yes/no; with no readable hours it falls back to the stall's own flag. */
export function isVenueOpenNow(venue: VenueSummary, now: Date = new Date()): boolean {
  const state = getVenueOpenStateNow(venue, now);
  return state.status === "unknown" ? venue.isOpen : state.status === "open";
}

export interface OpenAwareCandidates {
  candidates: DishDetail[];
  onlyClosed: boolean;
  hasUnverifiedHours: boolean;
  openStateByVenueId: Map<string, OpenState>;
}

/** Open stalls lead (Tier 1); stalls with unknown hours follow as Tier-2 fallback ("Hours unconfirmed"). */
export function preferOpenStalls(
  dishes: DishDetail[],
  venueById: ReadonlyMap<string, VenueSummary | undefined>,
  now: Date = new Date(),
): OpenAwareCandidates {
  const openStateByVenueId = new Map<string, OpenState>();
  let hasUnverifiedHours = false;
  const open: DishDetail[] = [];
  const unknown: DishDetail[] = [];
  const closed: DishDetail[] = [];
  for (const dish of dishes) {
    const venue = venueById.get(dish.venueId);
    let state = openStateByVenueId.get(dish.venueId);
    if (!state) {
      state = venue ? getVenueOpenStateNow(venue, now) : { status: "unknown" };
      openStateByVenueId.set(dish.venueId, state);
    }
    if (state.status === "open") {
      open.push(dish);
    } else if (state.status === "unknown") {
      hasUnverifiedHours = true;
      unknown.push(dish);
    } else {
      closed.push(dish);
    }
  }
  const candidates = [...open, ...unknown, ...closed];
  return {
    candidates,
    onlyClosed: open.length === 0 && unknown.length === 0 && closed.length > 0,
    hasUnverifiedHours,
    openStateByVenueId,
  };
}

/** "Opens 7am" / "Opens 5:30pm" as minutes from `now`; Infinity when there is no time to read. */
export function minutesUntilOpening(state: OpenState, now: Date = new Date()): number {
  const match = /opens (\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(state.detail ?? "");
  if (!match) return Number.POSITIVE_INFINITY;
  const hour = (Number(match[1]) % 12) + (match[3].toLowerCase() === "pm" ? 12 : 0);
  const opensAt = hour * 60 + Number(match[2] ?? 0);
  const wait = opensAt - getSingaporeMinutes(now);
  return wait >= 0 ? wait : wait + 24 * 60;
}

/** "Open now · Closes 9pm", "Closed today", "Closed · Opens 7am": never "Closed · Closed today". */
export function formatOpenLabel(state: OpenState | undefined): string | undefined {
  if (!state) return undefined;
  if (state.status === "unknown") return "Hours unconfirmed";
  if (state.status === "open") return ["Open now", state.detail].filter(Boolean).join(" · ");
  if (!state.detail) return "Closed";
  return /^closed/i.test(state.detail) ? state.detail : `Closed · ${state.detail}`;
}
