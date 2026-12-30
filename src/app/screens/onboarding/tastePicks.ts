import { similarityScore } from "@/lib/ai/similarityScore";
import {
  getHungryService,
  getOnboardingZoneDishes,
  getServiceProvider,
} from "@/lib/services/serviceProvider";
import { getDiscoveryFallbackOnboardingDishes } from "@/lib/services/supabase/onboardingPicks";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import type { DishDetail } from "@/types/domain";
import { buildResultPicks } from "./fillResultPicks";

// The server is asked for more than the grid needs: diet and budget are applied afterwards.
const SLATE_OVERFETCH = 3;
// Server picks start near the user and widen until there are enough dishes.
const TASTE_PICK_RADII_METERS = [3000, 10000, undefined];
/** Dishes the new onboarding fetches once and shares between its grid, swipe and results. */
export const ONBOARDING_POOL_SIZE = 24;

const NON_MEAL_PATTERN =
  /\b(drinking water|mineral water|coca-?cola|coke|sprite|pepsi|fanta|iced tea|bottled|can drink|family set|party set|bundle for|garlic toast \(each\)|^corn(\s*\(jr\))?$)\b/i;

/**
 * Filters obvious standalone drinks/sides/family sets (falling back to the original list if
 * filtering would leave nothing) and interleaves venues round-robin with at most `maxPerVenue`.
 */
export function curateOnboardingPool(
  dishes: readonly DishDetail[],
  options: { maxPerVenue?: number } = {},
): DishDetail[] {
  const maxPerVenue = options.maxPerVenue ?? 2;
  const meals = dishes.filter((dish) => !NON_MEAL_PATTERN.test(dish.name));
  const source = meals.length > 0 ? meals : [...dishes];

  const byVenue = new Map<string, DishDetail[]>();
  const seenIds = new Set<string>();
  for (const dish of source) {
    if (seenIds.has(dish.id)) continue;
    seenIds.add(dish.id);
    const key = dish.venueId || dish.venueName || dish.id;
    const bucket = byVenue.get(key) ?? [];
    if (bucket.length < maxPerVenue) {
      bucket.push(dish);
      byVenue.set(key, bucket);
    }
  }

  const curated: DishDetail[] = [];
  for (let round = 0; round < maxPerVenue; round += 1) {
    for (const bucket of byVenue.values()) {
      const item = bucket[round];
      if (item) curated.push(item);
    }
  }
  return curated;
}

/** Dishes ranked by the quiz taste vector on the server (get_taste_recommendations). */
export async function loadTastePicks(count: number): Promise<DishDetail[]> {
  const { tasteVector, dietaryPreferences, maxDishBudget } = useProfileStore.getState().profile;
  const { coordinate, isApproximate } = getEffectiveLocation(useLocationStore.getState());
  const location = isApproximate ? undefined : coordinate;
  let picks: DishDetail[] = [];
  // n-plus-one-ok: widens the radius step by step and stops at the first slate that is full enough.
  for (const radiusMeters of location ? TASTE_PICK_RADII_METERS : [undefined]) {
    const slate = await getHungryService().recommendations.getSlate({
      surface: "home",
      tasteProfile: tasteVector,
      dietaryFlags: dietaryPreferences,
      latitude: location?.latitude,
      longitude: location?.longitude,
      radiusMeters,
      limit: count * SLATE_OVERFETCH,
    });
    picks = slate.items.map((item) => item.dish);
    const fitting = buildResultPicks({
      ranked: picks,
      popular: [],
      count,
      dietaryFlags: dietaryPreferences,
      maxDishBudget,
    });
    if (fitting.length >= count) break;
  }
  return picks;
}

let cached: { key: string; promise: Promise<DishDetail[]> } | null = null;

function poolKey(count: number): string {
  const { tasteVector, dietaryPreferences, maxDishBudget } = useProfileStore.getState().profile;
  const { coordinate, isApproximate } = getEffectiveLocation(useLocationStore.getState());
  return JSON.stringify([
    count,
    getServiceProvider().mode,
    tasteVector,
    dietaryPreferences,
    maxDishBudget ?? null,
    isApproximate ? null : coordinate,
  ]);
}

const seenDishes = new Map<string, DishDetail>();

/**
 * Every dish a pool has offered in this run that fits the diet, also those the budget (asked
 * after the hearts) left out of the current pool.
 */
export function getSeenOnboardingDishes(): DishDetail[] {
  return buildResultPicks({
    ranked: [...seenDishes.values()],
    popular: [],
    count: seenDishes.size,
    dietaryFlags: useProfileStore.getState().profile.dietaryPreferences,
    maxDishBudget: undefined,
  }).map(({ dish }) => dish);
}

/** Forgets the shared pool (used when the person starts over, and by tests). */
export function clearOnboardingDishPool(): void {
  cached = null;
  seenDishes.clear();
}

/**
 * Published Jurong West dishes with approved photos, filtered to the diner’s diet and budget. Fetched once per set of answers, so the grid,
 * the swipe and the results share one request; a changed answer fetches again. A failed fetch is
 * not remembered, so Retry really retries.
 */
export function loadOnboardingDishPool(
  count: number = ONBOARDING_POOL_SIZE,
): Promise<DishDetail[]> {
  const key = poolKey(count);
  if (cached?.key === key) return cached.promise;
  const promise = (async () => {
    const { dietaryPreferences, maxDishBudget, tasteVector } = useProfileStore.getState().profile;
    if (getServiceProvider().mode !== "mock") {
      const zoneDishes = await getOnboardingZoneDishes();
      const uniqueVenueCount = new Set(zoneDishes.map((d) => d.venueId)).size;
      let combined = zoneDishes;
      if (dietaryPreferences.length === 0 && uniqueVenueCount < 6) {
        const { coordinate, isApproximate } = getEffectiveLocation(useLocationStore.getState());
        const fallbackDishes = await getDiscoveryFallbackOnboardingDishes(
          isApproximate ? undefined : coordinate,
        ).catch(() => []);
        if (fallbackDishes.length > 0) combined = [...zoneDishes, ...fallbackDishes];
      }
      const sorted = [...combined].sort(
        (left, right) =>
          similarityScore(right.tasteVector, tasteVector) -
          similarityScore(left.tasteVector, tasteVector),
      );
      const ranked = curateOnboardingPool(sorted, { maxPerVenue: 2 });
      return buildResultPicks({
        ranked,
        popular: [],
        count,
        dietaryFlags: dietaryPreferences,
        maxDishBudget,
      }).map(({ dish }) => dish);
    }
    const ranked = await loadTastePicks(count);
    const matches = buildResultPicks({
      ranked,
      popular: [],
      count,
      dietaryFlags: dietaryPreferences,
      maxDishBudget,
    });
    if (matches.length >= count) return matches.map((pick) => pick.dish);
    const popular = await getHungryService().discovery.listPopularNearby();
    return buildResultPicks({
      ranked,
      popular,
      count,
      dietaryFlags: dietaryPreferences,
      maxDishBudget,
    }).map((pick) => pick.dish);
  })();
  cached = { key, promise };
  promise.then(
    (dishes) => dishes.forEach((dish) => seenDishes.set(dish.id, dish)),
    () => {
      if (cached?.promise === promise) cached = null;
    },
  );
  return promise;
}
