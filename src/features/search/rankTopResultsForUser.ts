import { isMainDish } from "@/features/discover/mainDishes";
import { matchesMealSlot, type MealSlot } from "@/features/discover/mealTime";
import { normalizeFoodType } from "@/lib/ai/foodHistory";
import { multiInterestTasteMatch, type TasteCluster } from "@/lib/ai/multiInterestTaste";
import {
  hasActivePreferenceSignals,
  isDishSuppressedByPreferenceV3,
  scoreDishV3,
  type PreferenceDishInput,
  type PreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import type { CatalogRawDishCard } from "@/lib/services/catalog";
import type { TasteVector } from "@/types/domain";

export interface TopResultsUserContext {
  hasQuery: boolean;
  trustedPalate?: TasteVector;
  tasteClusters?: readonly TasteCluster[];
  preferenceStateV3?: PreferenceStateV3;
  dismissedDishIds?: ReadonlySet<string>;
  mutedFoodTypes?: ReadonlySet<string>;
  likedDishIds?: ReadonlySet<string>;
  likedFoodTypes?: ReadonlySet<string>;
  likedCuisines?: ReadonlySet<string>;
  maxDishBudget?: number;
  mealSlot?: MealSlot;
  venueRatingsById?: ReadonlyMap<string, number>;
}

const NEUTRAL_TASTE_NORM = 0.48;
const BROWSE_NEUTRAL_TASTE_NORM = 0.5;
const MIN_TASTE_CONFIDENCE = 0.3;

function toPreferenceDishInput(card: CatalogRawDishCard): PreferenceDishInput {
  const price = card.price ?? 0;
  return {
    id: card.id,
    name: card.name,
    description: card.description,
    price,
    priceRange: card.priceRange || (price <= 6 ? "$" : price <= 15 ? "$$" : "$$$"),
    distanceMeters: card.distanceMeters ?? 0,
    rating: card.rating ?? 0,
    reviewCount: card.reviewCount ?? 0,
    tasteTags: card.sectionTags ?? [],
    cuisineTags: card.cuisineTags ?? [],
    foodTypeTag: card.foodType,
    tasteVector: card.tasteVector ?? {
      sweet: 5,
      spicy: 5,
      sour: 5,
      salty: 5,
      rich: 5,
      aromatic: 5,
    },
    tasteConfidence: card.tasteConfidence,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizedRating(
  card: CatalogRawDishCard,
  venueRatingsById?: ReadonlyMap<string, number>,
): number {
  const ownRating =
    card.rating && card.reviewCount && card.reviewCount > 0 ? card.rating : undefined;
  const venueRating = venueRatingsById?.get(card.venueId);
  const raw = ownRating ?? (venueRating && venueRating > 0 ? venueRating : undefined);
  if (raw === undefined) return 0.5;
  return clamp01((raw - 2.5) / 2.5);
}

function budgetComfortNorm(price: number | undefined, maxDishBudget: number | undefined): number {
  if (price === undefined || maxDishBudget === undefined || maxDishBudget <= 0) return 0.5;
  if (price <= maxDishBudget) return 1;
  const overRatio = (price - maxDishBudget) / maxDishBudget;
  return clamp01(1 - overRatio * 1.2);
}

function mealSuitabilityNorm(card: CatalogRawDishCard, mealSlot: MealSlot | undefined): number {
  const main = isMainDish({ name: card.name });
  if (!mealSlot) return main ? 0.75 : 0.35;
  const fitsSlot = matchesMealSlot(
    {
      dishName: card.name,
      venueName: card.venueName,
      foodTypeTag: card.foodType,
      foodCategory: card.foodCategory,
      cuisineTags: card.cuisineTags,
      sectionTags: card.sectionTags,
    },
    {
      name: card.name,
      venueName: card.venueName,
      foodTypeTag: card.foodType,
      cuisineTags: card.cuisineTags,
      tasteTags: card.sectionTags,
    },
    mealSlot,
  );
  if (fitsSlot && main) return 1;
  if (fitsSlot) return 0.7;
  if (main) return 0.45;
  return 0.15;
}

/**
 * Ranks dish results for the "Top results" filter so featured dishes reflect the diner's palate,
 * preferences, meal context, budget, and stall variety — not strictly raw rating or distance.
 *
 * - When `hasQuery` is true: keeps the existing `0.65 * relevance + 0.35 * taste` baseline (preserving
 *   text-match accuracy) with bounded nudges for preferences, budget, and quality, plus demotion of
 *   dismissed/suppressed dishes.
 * - When `hasQuery` is false: leads with taste similarity, preference affinity, meal suitability,
 *   and gentle quality/budget nudges, followed by a light stall-diversity pass.
 */
export function rankTopResultsForUser(
  dishes: readonly CatalogRawDishCard[],
  context: TopResultsUserContext,
): CatalogRawDishCard[] {
  if (dishes.length <= 1) return [...dishes];

  const {
    hasQuery,
    trustedPalate,
    tasteClusters,
    preferenceStateV3,
    dismissedDishIds,
    mutedFoodTypes,
    likedDishIds,
    likedFoodTypes,
    likedCuisines,
    maxDishBudget,
    mealSlot,
    venueRatingsById,
  } = context;

  const hasV3 = Boolean(preferenceStateV3 && hasActivePreferenceSignals(preferenceStateV3));
  const total = dishes.length;

  const scored = dishes.map((card, index) => {
    const relevanceNorm = 1 - index / Math.max(total - 1, 1);
    const hasTaste = Boolean(
      trustedPalate && card.tasteVector && (card.tasteConfidence ?? 0) >= MIN_TASTE_CONFIDENCE,
    );
    const tasteNorm = hasTaste
      ? clamp01(
          multiInterestTasteMatch({
            baseVector: trustedPalate!,
            clusters: tasteClusters,
            mealSlot,
            dishVector: card.tasteVector!,
          }) / 100,
        )
      : hasQuery
        ? NEUTRAL_TASTE_NORM
        : BROWSE_NEUTRAL_TASTE_NORM;

    const foodTypeKey = normalizeFoodType(card.foodType);
    const isMuted = Boolean(foodTypeKey && mutedFoodTypes?.has(foodTypeKey));
    const isLikedDish = Boolean(likedDishIds?.has(card.id));
    const isLikedFoodType = Boolean(foodTypeKey && likedFoodTypes?.has(foodTypeKey));
    const isLikedCuisine = Boolean(
      card.cuisineTags?.some((tag) => likedCuisines?.has(tag.trim().toLowerCase())),
    );

    const prefInput = hasV3 ? toPreferenceDishInput(card) : undefined;
    const isDismissed = Boolean(dismissedDishIds?.has(card.id));
    const isSuppressed = Boolean(
      isDismissed ||
      (hasV3 &&
        preferenceStateV3 &&
        prefInput &&
        isDishSuppressedByPreferenceV3(preferenceStateV3, prefInput)),
    );

    const v3Norm =
      hasV3 && preferenceStateV3 && prefInput
        ? clamp01(scoreDishV3(preferenceStateV3, prefInput).finalScore / 100)
        : 0.5;

    const hasExplicitSignals =
      isLikedDish ||
      isLikedFoodType ||
      isLikedCuisine ||
      isMuted ||
      hasV3 ||
      maxDishBudget !== undefined;

    if (hasQuery) {
      let score = 0.65 * relevanceNorm + 0.35 * tasteNorm;
      if (hasExplicitSignals) {
        if (hasV3) score += (v3Norm - 0.5) * 0.16;
        if (isLikedDish) score += 0.06;
        else if (isLikedFoodType || isLikedCuisine) score += 0.04;
        if (isMuted) score -= 0.08;
        if (maxDishBudget !== undefined && card.price !== undefined) {
          score += (budgetComfortNorm(card.price, maxDishBudget) - 0.5) * 0.06;
        }
        const ratingN = normalizedRating(card, venueRatingsById);
        score += (ratingN - 0.5) * 0.08;
      }
      return { card, index, isSuppressed, score };
    }

    // Browse mode ("Dishes near you" / unqueried Top results): personalisation leads, rating is a gentle nudge.
    let affinityNorm = 0.5;
    if (hasV3) affinityNorm = v3Norm;
    if (isLikedDish) affinityNorm = Math.min(1, affinityNorm + 0.25);
    else if (isLikedFoodType || isLikedCuisine) affinityNorm = Math.min(1, affinityNorm + 0.16);
    if (isMuted) affinityNorm = Math.max(0, affinityNorm - 0.35);

    const mealNorm = mealSuitabilityNorm(card, mealSlot);
    const budgetNorm = budgetComfortNorm(card.price, maxDishBudget);
    const ratingNorm = normalizedRating(card, venueRatingsById);

    const score =
      0.38 * tasteNorm +
      0.22 * affinityNorm +
      0.15 * mealNorm +
      0.08 * relevanceNorm +
      0.1 * budgetNorm +
      0.07 * ratingNorm;

    return { card, index, isSuppressed, score };
  });

  if (hasQuery) {
    return scored
      .sort((a, b) => {
        if (a.isSuppressed !== b.isSuppressed) return a.isSuppressed ? 1 : -1;
        return b.score - a.score || a.index - b.index;
      })
      .map((entry) => entry.card);
  }

  // Light stall-diversity pass so a single stall doesn't monopolise the top slots.
  const venueCounts = new Map<string, number>();
  const remaining = scored.slice().sort((a, b) => {
    if (a.isSuppressed !== b.isSuppressed) return a.isSuppressed ? 1 : -1;
    return b.score - a.score || a.index - b.index;
  });
  const ordered: CatalogRawDishCard[] = [];
  const used = new Set<number>();

  while (ordered.length < remaining.length) {
    let bestIdx = -1;
    let bestEffective = -Infinity;
    let bestSuppressed = true;
    for (let i = 0; i < remaining.length; i += 1) {
      if (used.has(i)) continue;
      const entry = remaining[i];
      if (!bestSuppressed && entry.isSuppressed) break;
      const count = entry.card.venueId ? (venueCounts.get(entry.card.venueId) ?? 0) : 0;
      const penalty = count === 0 ? 0 : count === 1 ? 0.09 : 0.16;
      const effective = entry.score - penalty;
      if (
        bestIdx === -1 ||
        (bestSuppressed && !entry.isSuppressed) ||
        (entry.isSuppressed === bestSuppressed && effective > bestEffective)
      ) {
        bestIdx = i;
        bestEffective = effective;
        bestSuppressed = entry.isSuppressed;
      }
    }
    if (bestIdx === -1) break;
    used.add(bestIdx);
    const chosen = remaining[bestIdx];
    ordered.push(chosen.card);
    if (chosen.card.venueId) {
      venueCounts.set(chosen.card.venueId, (venueCounts.get(chosen.card.venueId) ?? 0) + 1);
    }
  }

  return ordered;
}
