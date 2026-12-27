import { normalizeTokenKey } from "@/lib/ai/preferenceEngineV3";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import type { DietaryFlag, DishDetail } from "@/types/domain";

const DIETARY_FLAG_TO_AVOID_TOKENS: Partial<Record<DietaryFlag, readonly string[]>> = {
  pork_free: ["pork", "lard"],
  beef_free: ["beef"],
  halal: ["pork", "lard"],
  shellfish_free: ["prawn", "shrimp", "crab", "lobster", "shellfish", "clam", "mussel", "oyster"],
  fish_free: ["fish"],
  mollusc_free: ["clam", "mussel", "oyster", "squid", "sotong"],
  peanut_free: ["peanut"],
  nut_free: ["peanut", "cashew", "almond", "walnut"],
  egg_free: ["egg"],
  dairy_free: ["cheese", "butter", "cream", "milk"],
  sesame_free: ["sesame"],
  vegetarian: ["beef", "pork", "chicken", "duck", "mutton", "lamb"],
  vegan: ["beef", "pork", "chicken", "duck", "mutton", "lamb"],
  pescatarian: ["beef", "pork", "chicken", "duck", "mutton", "lamb"],
};

export function dietaryFlagsToAvoidTokens(flags: readonly DietaryFlag[]): string[] {
  const tokens = new Set<string>();
  for (const flag of flags) {
    const mapped = DIETARY_FLAG_TO_AVOID_TOKENS[flag];
    if (!mapped) continue;
    for (const token of mapped) tokens.add(token);
  }
  return Array.from(tokens);
}

/** The strength seedFromPreferences gives an avoid; a dish the person turned down makes it 1 or 2. */
const SEEDED_AVOID_STRENGTH = 1.2;

/**
 * Takes back the avoids that a diet choice added once the choice is gone; without this, un-ticking
 * Vegan would keep meat dishes low for good. What the person turned down on a dish stays.
 */
export function removeDietaryAvoids(
  previous: readonly DietaryFlag[],
  next: readonly DietaryFlag[],
): void {
  const kept = new Set(dietaryFlagsToAvoidTokens(next).map(normalizeTokenKey));
  for (const key of dietaryFlagsToAvoidTokens(previous).map(normalizeTokenKey)) {
    const { state, removeAvoidToken } = usePreferenceV3Store.getState();
    if (kept.has(key)) continue;
    if (state.penalties.avoidedTokens[key]?.strength !== SEEDED_AVOID_STRENGTH) continue;
    removeAvoidToken(key);
  }
}

/**
 * Feeds onboarding dietary flags, hearted dishes, and left-swiped dishes into
 * `usePreferenceV3Store` idempotently so Discover, Taste Palette, and Decide For Me
 * immediately reflect onboarding answers without waiting for a post-auth round-trip.
 */
export function syncOnboardingSignalsToPreferenceV3(params: {
  dishes: readonly DishDetail[];
  likedDishIds: readonly string[];
  passedDishIds: readonly string[];
  dietaryPreferences: readonly DietaryFlag[];
}): void {
  const store = usePreferenceV3Store.getState();
  const avoidIngredients = dietaryFlagsToAvoidTokens(params.dietaryPreferences).filter(
    (token) => !store.state.penalties.avoidedTokens[token],
  );
  if (avoidIngredients.length > 0) {
    store.seedFromPreferences({ avoidIngredients });
  }

  const dishesById = new Map(params.dishes.map((dish) => [dish.id, dish]));

  for (const dishId of params.likedDishIds) {
    const dish = dishesById.get(dishId);
    if (!dish) continue;
    if (usePreferenceV3Store.getState().state.likedDishIds.includes(dishId)) continue;
    store.recordFeedback(dish, { action: "like" });
  }

  for (const dishId of params.passedDishIds) {
    const dish = dishesById.get(dishId);
    if (!dish) continue;
    if (usePreferenceV3Store.getState().state.penalties.dislikedDishIds[dishId]) continue;
    store.recordFeedback(dish, { action: "dislike", reason: "general" });
  }
}
