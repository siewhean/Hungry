import type { MealSlot } from "./mealTime";
import { hasVerifiedDietaryEvidence } from "./dietaryEvidence";
import { isTopPickMeal } from "./topPickMeal";
import { getFoodFamilyKey } from "./dishCourse";
import { isSoldOut } from "@/features/merchant/menuSections";
import { unroundedDistanceMeters } from "@/lib/geo/distance";
import type { Bite } from "@/lib/services/types";
import type { Coordinate, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

export const TOP_PICK_RADIUS = 1000;
export const BUILDING_CENTROID_UNCERTAINTY_METERS = 80;
export const pickLabels: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  supper: "Late-night meals",
};

function validPoint(point: Coordinate) {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    Math.abs(point.latitude) <= 90 &&
    Math.abs(point.longitude) <= 180 &&
    (point.latitude !== 0 || point.longitude !== 0)
  );
}

// A grid-centred feed distance is rounded to the nearest metre. Include both
// the rounding allowance and the phone-to-cell offset before testing the cap.
// When coordinates only point to a building centroid (not the stall itself), add a
// conservative uncertainty margin on either distance path.
export function pickDistance(
  gps: Coordinate,
  pin: Coordinate | undefined,
  cell: Coordinate | undefined,
  reported?: number,
  coordinateSource?: "venue" | "building",
): number | undefined {
  if (!validPoint(gps)) return;
  let distance: number;
  if (pin && validPoint(pin)) {
    distance = unroundedDistanceMeters(gps, pin);
  } else if (
    cell &&
    validPoint(cell) &&
    reported != null &&
    Number.isFinite(reported) &&
    reported > 0
  ) {
    distance = reported + 0.5 + unroundedDistanceMeters(gps, cell);
  } else return;
  if (coordinateSource === "building") distance += BUILDING_CENTROID_UNCERTAINTY_METERS;
  if (distance <= TOP_PICK_RADIUS) return Math.max(1, Math.ceil(distance));
}

export type PickRejection =
  | "location"
  | "identity"
  | "duplicate"
  | "hours"
  | "sold_out"
  | "snoozed"
  | "dietary"
  | "budget"
  | "distance"
  | "meal";
interface PickContext {
  /** Optional evaluation hook. Each rejected candidate contributes exactly once. */
  onReject?: (reason: PickRejection) => void;
  gps?: Coordinate;
  cell?: Coordinate;
  venues: readonly VenueSummary[];
  dishes: ReadonlyMap<string, DishDetail>;
  hours: ReadonlyMap<string, "open" | "unknown" | "closed">;
  slot: MealSlot;
  now: number;
  requirements: readonly DietaryFlag[];
  maxPrice?: number | null;
  snoozed: Readonly<Record<string, number>>;
}

// Filter before ranking. Only a venue from this feed can vouch for a grid distance.
export function eligibleTopPicks(bites: readonly Bite[], ctx: PickContext): Bite[] {
  const gps = ctx.gps;
  if (!gps) {
    if (ctx.onReject) for (const _bite of bites) ctx.onReject("location");
    return [];
  }
  const venues = new Map(ctx.venues.map((v) => [v.id, v]));
  const seen = new Set<string>();
  const eligible: Bite[] = [];
  for (const bite of bites) {
    const dish = ctx.dishes.get(bite.dishId);
    const venue = venues.get(bite.venueId);
    if (!dish || !venue || dish.id !== bite.dishId || dish.venueId !== venue.id) {
      ctx.onReject?.("identity");
      continue;
    }
    if (seen.has(dish.id)) {
      ctx.onReject?.("duplicate");
      continue;
    }
    const status = ctx.hours.get(venue.id);
    if (status === "closed" || (ctx.slot === "supper" && status !== "open")) {
      ctx.onReject?.("hours");
      continue;
    }
    if (isSoldOut(dish.availabilityFlags)) {
      ctx.onReject?.("sold_out");
      continue;
    }
    if ((ctx.snoozed[dish.id] ?? 0) > ctx.now) {
      ctx.onReject?.("snoozed");
      continue;
    }
    if (!hasVerifiedDietaryEvidence(dish, ctx.requirements, { nowMs: ctx.now })) {
      ctx.onReject?.("dietary");
      continue;
    }
    if (ctx.maxPrice && !(dish.price > 0 && dish.price <= ctx.maxPrice)) {
      ctx.onReject?.("budget");
      continue;
    }
    const distanceMeters = pickDistance(
      gps,
      dish.venuePin,
      ctx.cell,
      venue.distanceMeters,
      dish.coordinateSource ?? venue.coordinateSource,
    );
    if (distanceMeters == null) {
      ctx.onReject?.("distance");
      continue;
    }
    if (!isTopPickMeal(bite, dish, ctx.slot)) {
      ctx.onReject?.("meal");
      continue;
    }
    seen.add(dish.id);
    eligible.push({ ...bite, distanceMeters });
  }
  return eligible;
}

export function chooseTopPicks(ranked: readonly Bite[], previous: readonly string[]): Bite[] {
  const selected: Bite[] = [];
  const families = new Set<string>();
  const stalls = new Set<string>();
  const shown = new Set(previous);
  for (const repeat of [false, true]) {
    const pool = ranked.filter((bite) => shown.has(bite.dishId) === repeat);
    for (const diversify of [true, false]) {
      for (const bite of pool) {
        const family = getFoodFamilyKey(bite);
        if (selected.some((b) => b.dishId === bite.dishId)) continue;
        if (diversify && (stalls.has(bite.venueId) || families.has(family))) continue;
        families.add(family);
        stalls.add(bite.venueId);
        selected.push(bite);
        if (selected.length === 3) return selected;
      }
    }
  }
  return selected;
}
