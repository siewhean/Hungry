import { processExplicitFeedback } from "@/lib/ai/tasteEngine";
import type { DishDetail, TasteVector } from "@/types/domain";

export const NEUTRAL_TASTE_VECTOR: TasteVector = {
  sweet: 5,
  spicy: 5,
  sour: 5,
  salty: 5,
  rich: 5,
  aromatic: 5,
};

export const MIN_ONBOARDING_TASTE_SIGNALS = 3;

let lastSeed: { base: TasteVector; seeded: TasteVector } | null = null;

/**
 * The vector to seed from. Back from the picks and on again seeds a second time; starting from
 * the already seeded vector would count every heart and pass twice, so while the profile still
 * holds that result, the vector it was made from is used again.
 */
export function onboardingSeedBase(current: TasteVector): TasteVector {
  const seeded = lastSeed?.seeded;
  const unchanged =
    seeded !== undefined &&
    (Object.keys(current) as (keyof TasteVector)[]).every((key) => current[key] === seeded[key]);
  return unchanged && lastSeed ? lastSeed.base : current;
}

export function rememberOnboardingSeed(base: TasteVector, seeded: TasteVector): void {
  lastSeed = { base, seeded };
}

export interface OnboardingTasteSeedResult {
  tasteVector: TasteVector;
  signalCount: number;
  hasEnoughSignals: boolean;
}

/**
 * Seeds a diner's initial 6-axis taste vector from onboarding dish likes and passes.
 * Marks onboarding as personalised once >= 3 signals have been collected.
 */
export function seedTasteVectorFromOnboarding(params: {
  likedDishIds: readonly string[];
  passedDishIds: readonly string[];
  dishesById: ReadonlyMap<string, Pick<DishDetail, "id" | "tasteVector" | "tasteConfidence">>;
  baseVector?: TasteVector;
}): OnboardingTasteSeedResult {
  const { likedDishIds, passedDishIds, dishesById, baseVector = NEUTRAL_TASTE_VECTOR } = params;
  let vector: TasteVector = { ...baseVector };
  let signalCount = 0;

  for (const dishId of likedDishIds) {
    const dish = dishesById.get(dishId);
    signalCount += 1;
    if (!dish) continue;
    vector = processExplicitFeedback(vector, {
      type: "dish_like",
      dishVector: dish.tasteVector,
      dishConfidence: dish.tasteConfidence ?? 0.8,
    });
  }

  for (const dishId of passedDishIds) {
    const dish = dishesById.get(dishId);
    signalCount += 1;
    if (!dish) continue;
    vector = processExplicitFeedback(vector, {
      type: "dismissed",
      dishVector: dish.tasteVector,
      dishConfidence: dish.tasteConfidence ?? 0.8,
    });
  }

  return {
    tasteVector: vector,
    signalCount,
    hasEnoughSignals: signalCount >= MIN_ONBOARDING_TASTE_SIGNALS,
  };
}
