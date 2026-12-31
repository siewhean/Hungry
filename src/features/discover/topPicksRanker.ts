import { detectDietaryContradictions } from "@/features/discover/dietaryEvidence";
import { getFoodFamilyKey } from "@/features/discover/dishCourse";
import { isLateNightDish } from "@/features/discover/bites";
import type { MealSlot } from "@/features/discover/mealTime";
import { eligibleTopPicks } from "@/features/discover/topPicks";
import { resolveFoodOpenness } from "@/lib/ai/exploration";
import type { FoodHistory } from "@/lib/ai/foodHistory";
import {
  canonicalDishKey,
  canonicalVenueBrand,
  extractCookingMethod,
  hasActivePreferenceSignals,
  inferPortionType,
  isDishSuppressedByPreferenceV3,
  scoreDishV3,
  type PreferenceDishInput,
  type PreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import { similarityScore } from "@/lib/ai/similarityScore";
import { isNeutralTasteVector } from "@/lib/ai/tasteEngine";
import { explainDishForPalate } from "@/lib/ai/tasteExplanation";
import { tasteTrust, tasteWeight } from "@/lib/ai/tasteTrust";
import { isHungryAiDishAssetUrl, sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import type { Coordinate, DishDetail, TasteKey, UserProfile, VenueSummary } from "@/types/domain";

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_EATEN_STRONG_MS = 48 * 60 * 60 * 1000;
const RECENT_EATEN_MILD_MS = 7 * DAY_MS;

const TASTE_AXES: readonly TasteKey[] = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];

export interface TopPickScoreBreakdown {
  total: number;
  v3PreferenceScore: number;
  tasteVectorScore: number;
  historyAffinityScore: number;
  cuisineBudgetScore: number;
  qualityPrior: number;
  contextBonus: number;
  proximityTieBreak: number;
  imageTieBreak?: number;
  recencyPenalty: number;
  noveltyAdjustment: number;
}

export interface RankedTopPick {
  bite: Bite;
  dish: DishDetail;
  venue: VenueSummary;
  breakdown: TopPickScoreBreakdown;
  reason?: string;
}

export interface RankTopPicksInput {
  bites: readonly Bite[];
  dishes: ReadonlyMap<string, DishDetail>;
  venues: readonly VenueSummary[];
  hours: ReadonlyMap<string, "open" | "unknown" | "closed">;
  gps?: Coordinate;
  cell?: Coordinate;
  slot: MealSlot;
  now: number;
  profile: UserProfile;
  preferenceState: PreferenceStateV3;
  foodHistory?: FoodHistory;
  recentlyEatenDishIds?: Readonly<Record<string, number>>;
  repeatedSkipCounts?: Readonly<Record<string, number>>;
  previousShownIds: readonly string[];
  recentImpressionIds?: readonly string[];
  snoozed: Readonly<Record<string, number>>;
  limit?: number;
  /** Disable only for an offline ablation of contextual signals in this ranker. */
  enableContextualSignals?: boolean;
}

export interface RankTopPicksResult {
  eligible: RankedTopPick[];
  selected: RankedTopPick[];
  reasonsByDishId: Map<string, string>;
}

export function toPreferenceDishInput(
  dish: DishDetail,
  venue?: Pick<VenueSummary, "name" | "buildingName" | "cuisineTags">,
): PreferenceDishInput {
  return {
    id: dish.id,
    name: dish.name,
    description: dish.description,
    venueId: dish.venueId,
    venueName: dish.venueName || venue?.name,
    buildingName: venue?.buildingName,
    price: dish.price,
    priceRange: dish.priceRange,
    distanceMeters: dish.distanceMeters,
    rating: dish.rating,
    reviewCount: dish.reviewCount,
    tasteTags: dish.tasteTags,
    cuisineTags: dish.cuisineTags ?? venue?.cuisineTags,
    foodTypeTag: dish.foodTypeTag,
    course: dish.course,
    cookingMethod: dish.cookingMethod,
    portionType: dish.portionType,
    tasteVector: dish.tasteVector,
    tasteConfidence: dish.tasteConfidence,
  };
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function hasPersonalTasteVector(profile: UserProfile): boolean {
  return !isNeutralTasteVector(profile.tasteVector);
}

function isHighSpicy(dish: DishDetail): boolean {
  return tasteTrust(dish) !== "unknown" && (dish.tasteVector?.spicy ?? 0) >= 7;
}

function bayesianQualityPrior(dish: DishDetail): number {
  const count = Math.max(0, dish.reviewCount ?? 0);
  const rating = dish.rating > 0 && dish.rating <= 5 ? dish.rating : 4.0;
  const shrunk = (rating * count + 4.0 * 5) / (count + 5);
  return clamp01((shrunk - 2.5) / 2.5);
}

function preferredCuisineMatch(
  dish: DishDetail,
  venue: VenueSummary,
  profile: UserProfile,
): number {
  const normalize = (tag: string) =>
    tag
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\s_,./&()-]+/g, " ")
      .trim();
  const likedCuisines = (profile.onboardingCuisineIds ?? []).map(normalize).filter(Boolean);
  if (likedCuisines.length === 0) return 0;

  const dishCuisines = new Set(
    [...(dish.cuisineTags ?? []), ...(venue.cuisineTags ?? []), dish.foodTypeTag ?? ""]
      .map(normalize)
      .filter(Boolean),
  );
  for (const preferred of likedCuisines) {
    for (const candidate of dishCuisines) {
      if (` ${candidate} `.includes(` ${preferred} `)) {
        return 1;
      }
    }
  }
  return 0;
}

function budgetComfortScore(dish: DishDetail, maxBudget?: number | null): number {
  if (!maxBudget || maxBudget <= 0 || !(dish.price > 0)) return 0;
  if (dish.price > maxBudget) return -1;
  // Mild bonus for comfortable mid-to-low headroom inside the diner's budget.
  return clamp01(1 - dish.price / maxBudget) * 0.6 + 0.4;
}

function computeTasteVectorAlignment(dish: DishDetail, profile: UserProfile): number {
  const confidence = tasteWeight(dish);
  if (!confidence || !hasPersonalTasteVector(profile)) return 0;
  // Center raw cosine/similarity (positive [0..10] vectors cluster in 0.5..0.95) so true
  // flavour matches separate decisively from lukewarm dishes.
  const sim = clamp01(similarityScore(profile.tasteVector, dish.tasteVector));
  const stretched = clamp01((sim - 0.45) / 0.5);
  let clashPenalty = 0;
  let strongMatchBonus = 0;
  for (const axis of TASTE_AXES) {
    const userVal = profile.tasteVector[axis] ?? 5;
    const dishVal = dish.tasteVector?.[axis] ?? 5;
    if (userVal <= 3 && dishVal >= 7) clashPenalty += 0.22;
    else if (userVal >= 7 && dishVal <= 2.5) clashPenalty += 0.14;
    else if (userVal >= 6.5 && dishVal >= 6.5) strongMatchBonus += 0.08;
  }
  const direction = clamp01(
    stretched + Math.min(0.2, strongMatchBonus) - Math.min(0.55, clashPenalty),
  );
  return confidence * direction;
}

function hasVerifiedDishPhoto(bite: Bite, dish: DishDetail): boolean {
  if (dish.mediaRightsStatus === "ai_illustrative") return false;
  const clean = sanitizeCatalogImageUrl(dish.imageUrl || bite.photoUrl, {
    rightsStatus: dish.mediaRightsStatus,
  });
  return Boolean(clean && !isHungryAiDishAssetUrl(clean));
}

function buildGroundedReasonCandidates(params: {
  dish: DishDetail;
  bite: Bite;
  profile: UserProfile;
  preferenceState: PreferenceStateV3;
  v3PositiveReasons: readonly string[];
  foodHistory?: FoodHistory;
  slot?: MealSlot;
  cookingMethod?: string | null;
  withinLearnedSlotBudget?: boolean;
}): string[] {
  const {
    dish,
    bite,
    profile,
    preferenceState,
    v3PositiveReasons,
    foodHistory,
    slot,
    cookingMethod,
    withinLearnedSlotBudget,
  } = params;
  const candidates: string[] = [];
  const hasV3 = hasActivePreferenceSignals(preferenceState);
  const foodType = dish.foodTypeTag?.trim();
  const distanceMeters =
    typeof bite.distanceMeters === "number" && Number.isFinite(bite.distanceMeters)
      ? Math.max(1, Math.ceil(bite.distanceMeters))
      : undefined;
  const underBudget =
    Boolean(profile.maxDishBudget) && dish.price > 0 && dish.price <= (profile.maxDishBudget ?? 0);

  // 1. Verified palate headline (optionally grounded with real budget/distance context).
  if (tasteTrust(dish) === "verified" && hasPersonalTasteVector(profile)) {
    const explanation = explainDishForPalate(dish, profile);
    if (explanation.chips.length > 0 && explanation.headline) {
      if (underBudget && profile.maxDishBudget) {
        candidates.push(`${explanation.headline} · under S$${profile.maxDishBudget}`);
      } else if (distanceMeters !== undefined && distanceMeters <= 400) {
        candidates.push(`${explanation.headline} · ${distanceMeters} m away`);
      }
      candidates.push(explanation.headline);
    }
  }

  // 2. Concrete V3 preference match.
  if (hasV3 && v3PositiveReasons.length > 0) {
    for (const line of v3PositiveReasons) {
      if (!line.toLowerCase().startsWith("gentle ")) candidates.push(line);
    }
  }

  // 3. Learned cooking-method or slot budget match.
  if (cookingMethod && (preferenceState.weights[`cook:${cookingMethod}`] ?? 0) >= 0.45) {
    candidates.push(`Fits your preference for ${cookingMethod.replace(/_/g, " ")} dishes`);
  }
  if (withinLearnedSlotBudget && slot) {
    candidates.push(`Within your usual ${slot} budget`);
  }

  // 4. Liked food family from user history or onboarding cuisine.
  if (foodHistory && foodType && foodHistory.likedFoodTypes.has(foodType.toLowerCase())) {
    candidates.push(`Matches your taste for ${foodType.toLowerCase()}`);
  }

  // 5. Verified budget or nearby distance.
  if (underBudget) {
    candidates.push(
      profile.maxDishBudget ? `Under your S$${profile.maxDishBudget} budget` : "Within your budget",
    );
  }

  // 6. Verified reviews.
  if (dish.reviewCount > 0 && dish.rating > 0 && dish.rating <= 5) {
    candidates.push(
      `${dish.rating.toFixed(1)} from ${dish.reviewCount} ${dish.reviewCount === 1 ? "review" : "reviews"}`,
    );
  }

  // 7. Verified catalogue dietary compliance.
  const needs = profile.dietaryPreferences;
  if (needs.length > 0 && needs.every((flag) => dish.dietaryFlags.includes(flag))) {
    candidates.push("Matches catalogue dietary tags");
  }

  return Array.from(new Set(candidates));
}

function palateWordSignature(reason: string): string | null {
  if (!reason.includes("&")) return null;
  const base = reason.split("·")[0]?.trim().toLowerCase() ?? "";
  const words = base
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3)
    .sort();
  return words.length >= 2 ? words.join("|") : null;
}

function assignDistinctSlateReasons(
  picks: readonly RankedTopPick[],
  candidatesByDishId: ReadonlyMap<string, readonly string[]>,
): Map<string, string> {
  const usedReasons = new Set<string>();
  const usedPalateSignatures = new Set<string>();
  const assigned = new Map<string, string>();

  for (const pick of picks) {
    const options = candidatesByDishId.get(pick.dish.id) ?? [];
    let chosen: string | undefined;
    for (const option of options) {
      const norm = option.trim().toLowerCase();
      const sig = palateWordSignature(option);
      if (usedReasons.has(norm)) continue;
      if (sig && usedPalateSignatures.has(sig)) continue;
      chosen = option;
      usedReasons.add(norm);
      if (sig) usedPalateSignatures.add(sig);
      break;
    }
    const finalReason = chosen ?? options[0];
    if (finalReason) assigned.set(pick.dish.id, finalReason);
  }
  return assigned;
}

/**
 * Explicit 7-stage Top 3 recommendation pipeline:
 * 1. Candidate retrieval (passed in via `input.bites`)
 * 2. Strict eligibility (<=1 km, verified dietary flags, open/closure, meal slot, dislikes/avoids)
 * 3. Personalisation scoring (V3 preferences, verified taste vector, history, cuisine/budget, quality prior)
 * 4. Context & recency (meal-slot fit, gentle proximity tie-break, recently eaten cooldown, novelty/skips)
 * 5. Soft-maximised diversity (distinct stall/brand/family/canonical dish & spice balance; never drops valid sparse picks)
 * 6. Grounded explanations (evidence-backed only; zero fabricated palate claims)
 * 7. Feedback learning loop (handled in topPicksFeedback.ts)
 */
export function rankTopPicks(input: RankTopPicksInput): RankTopPicksResult {
  const limit = input.limit ?? 3;
  const venueById = new Map(input.venues.map((v) => [v.id, v]));
  const hasV3 = hasActivePreferenceSignals(input.preferenceState);
  const hasTaste = hasPersonalTasteVector(input.profile);
  const isColdStart =
    !hasV3 && !hasTaste && !(input.foodHistory && input.foodHistory.likedDishIds.size > 0);
  const reasonCandidatesByDishId = new Map<string, string[]>();
  const recentImpressionSet = new Set(input.recentImpressionIds ?? []);

  // Stage 2: Strict eligibility + explicit preference suppression.
  const baseEligible = eligibleTopPicks(input.bites, {
    gps: input.gps,
    cell: input.cell,
    venues: input.venues,
    dishes: input.dishes,
    hours: input.hours,
    slot: input.slot,
    now: input.now,
    requirements: input.profile.dietaryPreferences,
    maxPrice: input.profile.maxDishBudget,
    snoozed: input.snoozed,
  });

  const useContextual = input.enableContextualSignals !== false;
  const sgDate = new Date(input.now + 8 * 3600_000);
  const sgDay = sgDate.getUTCDay();
  const isWeekend = sgDay === 0 || sgDay === 6;
  const openness = resolveFoodOpenness(input.profile.tasteProfile);

  const eligible: RankedTopPick[] = [];
  for (const bite of baseEligible) {
    const dish = input.dishes.get(bite.dishId);
    const venue = venueById.get(bite.venueId);
    if (!dish || !venue) continue;

    if (dish.portionType === "sharing") continue;
    const v3Input = toPreferenceDishInput(dish, venue);
    if (
      hasV3 &&
      isDishSuppressedByPreferenceV3(input.preferenceState, v3Input, input.now, input.slot)
    ) {
      continue;
    }
    if (input.foodHistory?.dismissedDishIds.has(dish.id)) {
      continue;
    }

    // Stage 3: Personalisation signals.
    const v3Result = scoreDishV3(input.preferenceState, v3Input, {
      now: input.now,
      coursePolicy: "foodFirst",
      enableDistanceTieBreak: false,
    });
    const v3Normalized = hasV3 ? clamp01(v3Result.finalScore / 100) : 0;
    const tasteVectorScore = computeTasteVectorAlignment(dish, input.profile);

    let historyAffinityScore = 0;
    if (input.foodHistory) {
      const direct = input.foodHistory.dishScores.get(dish.id) ?? 0;
      const foodType = dish.foodTypeTag?.trim().toLowerCase();
      const familyBoost = foodType
        ? (input.foodHistory.likedFoodTypes.get(foodType) ?? 0) * 0.65
        : 0;
      historyAffinityScore = clamp01(Math.max(0, direct, familyBoost));
    }

    const hasLikedCuisines = (input.profile.onboardingCuisineIds ?? []).some((entry) =>
      Boolean(entry.trim()),
    );
    const hasBudget =
      typeof input.profile.maxDishBudget === "number" && input.profile.maxDishBudget > 0;
    const cuisineScore = preferredCuisineMatch(dish, venue, input.profile);
    const budgetScore = budgetComfortScore(dish, input.profile.maxDishBudget);
    // With only a budget to go on, let headroom matter instead of reserving
    // most of this signal for cuisine preferences the diner has never supplied.
    const cuisineBudgetScore =
      hasLikedCuisines && hasBudget
        ? clamp01(cuisineScore * 0.65 + Math.max(0, budgetScore) * 0.35)
        : hasBudget
          ? Math.max(0, budgetScore) * (isColdStart && useContextual ? 1 : 0.35)
          : hasLikedCuisines
            ? cuisineScore
            : 0;
    const qualityPrior = bayesianQualityPrior(dish);

    // Stage 4: Context, gentle proximity tie-break, recency & novelty.
    let contextBonus = 0;
    if (
      dish.mealClassificationSource === "manual" ||
      dish.mealClassificationSource === "catalog_verified"
    ) {
      contextBonus += 0.05;
    } else if (dish.mealClassificationSource === "auto_high_conf") {
      contextBonus += 0.03;
    }
    if (input.slot === "supper" && isLateNightDish(dish, venue.operatingHours)) {
      contextBonus += 0.06;
    }

    const cookMethod = useContextual ? extractCookingMethod(v3Input) : null;
    if (useContextual && cookMethod) {
      const cookW = input.preferenceState.weights[`cook:${cookMethod}`] ?? 0;
      if (cookW !== 0) {
        contextBonus += Math.max(-0.08, Math.min(0.1, cookW * 0.04));
      }
    }

    if (useContextual) {
      // Prefer an open stall to otherwise comparable choices with unconfirmed hours.
      if (input.hours.get(venue.id) === "open") contextBonus += 0.04;
      const portion = inferPortionType(v3Input);
      if (portion === "sharing") {
        contextBonus -= 0.4;
      } else if ((input.slot === "breakfast" || input.slot === "supper") && portion === "light") {
        contextBonus += 0.015;
      } else if ((input.slot === "lunch" || input.slot === "dinner") && portion === "regular") {
        contextBonus += 0.01;
      }
    }

    const learnedSlotCap = useContextual
      ? (input.preferenceState.slotBudgetCeilings?.[input.slot] ??
        input.preferenceState.slotBudgetCeilings?.all)
      : undefined;
    let withinLearnedSlotBudget = false;
    if (
      useContextual &&
      typeof learnedSlotCap === "number" &&
      learnedSlotCap > 0 &&
      dish.price > 0
    ) {
      if (dish.price <= learnedSlotCap) {
        contextBonus += 0.04;
        withinLearnedSlotBudget = true;
      } else {
        contextBonus -= 0.14;
      }
    }

    const distanceMeters = bite.distanceMeters ?? 1000;
    if (
      useContextual &&
      typeof input.preferenceState.preferredMaxDistanceMeters === "number" &&
      distanceMeters > input.preferenceState.preferredMaxDistanceMeters
    ) {
      contextBonus -= 0.08;
    }

    if (useContextual) {
      if (!isWeekend && input.slot === "lunch" && dish.price > 0 && dish.price <= 8.5) {
        contextBonus += 0.01;
      } else if (isWeekend && dish.rating >= 4.4 && dish.reviewCount >= 5) {
        contextBonus += 0.015;
      }
    }

    // Strictly bounded proximity tie-break (<= 0.025) so distance never overrides preference.
    const proximityTieBreak = clamp01(1 - Math.min(distanceMeters, 1000) / 1000) * 0.025;
    // Strictly bounded image tie-break (<= 0.025) so verified photos win ties without overriding relevance.
    const imageTieBreak = hasVerifiedDishPhoto(bite, dish) ? 0.025 : 0;
    // Penalise dishes whose own claimed dietary flags contradict their dish name (data-quality guard).
    const selfContradictionPenalty =
      dish.dietaryFlags.length > 0 &&
      detectDietaryContradictions(dish, dish.dietaryFlags).length > 0
        ? 0.25
        : 0;

    const lastEatenFromVariety = input.recentlyEatenDishIds?.[dish.id] ?? 0;
    const lastEatenFromV3 = input.preferenceState.penalties.eatenCooldowns?.[dish.id] ?? 0;
    const lastEatenAt = Math.max(lastEatenFromVariety, lastEatenFromV3);
    let recencyPenalty = 0;
    if (lastEatenAt > 0 && Number.isFinite(lastEatenAt)) {
      const age = input.now - lastEatenAt;
      if (age >= 0 && age < RECENT_EATEN_STRONG_MS) recencyPenalty = 0.45;
      else if (age >= 0 && age < RECENT_EATEN_MILD_MS) recencyPenalty = 0.18;
    }

    let noveltyAdjustment = 0;
    const isSkipped = (input.repeatedSkipCounts?.[dish.id] ?? 0) >= 3;
    const isRecentlySeen = recentImpressionSet.has(dish.id);
    const triedBefore =
      input.profile.reviewedDishIds.includes(dish.id) ||
      (lastEatenAt > 0 && input.now - lastEatenAt >= RECENT_EATEN_MILD_MS);
    const foodTypeKey = dish.foodTypeTag?.trim().toLowerCase();
    const isFamiliarLiked =
      input.preferenceState.likedDishIds.includes(dish.id) ||
      input.preferenceState.lovedDishIds.includes(dish.id) ||
      Boolean(foodTypeKey && (input.foodHistory?.likedFoodTypes.get(foodTypeKey) ?? 0) > 0.3);

    if (useContextual) {
      if (openness === "favourites") {
        if (isFamiliarLiked && recencyPenalty === 0) noveltyAdjustment += 0.08;
        else if (!isSkipped && (dish.reviewCount ?? 0) >= 25 && (dish.rating ?? 0) >= 4.2) {
          noveltyAdjustment += 0.05;
        } else if (
          !triedBefore &&
          !isSkipped &&
          !isRecentlySeen &&
          (v3Normalized > 0.55 || tasteVectorScore > 0.55)
        ) {
          noveltyAdjustment += 0.01;
        }
      } else if (openness === "adventurous") {
        const reviewCount = Math.max(0, dish.reviewCount ?? 0);
        if (!triedBefore && !isSkipped && !isRecentlySeen) {
          if (reviewCount > 0 && reviewCount <= 25 && dish.rating >= 3.9) {
            noveltyAdjustment += 0.18 / Math.sqrt(reviewCount + 1);
          } else if (reviewCount === 0 && dish.rating === 0) {
            noveltyAdjustment += 0.05;
          }
          if (v3Normalized > 0.5 || tasteVectorScore > 0.5) {
            noveltyAdjustment += 0.05;
          }
        }
      } else {
        if (
          !triedBefore &&
          !isSkipped &&
          !isRecentlySeen &&
          (v3Normalized > 0.55 || tasteVectorScore > 0.55)
        ) {
          noveltyAdjustment += 0.04;
        }
        if (isFamiliarLiked && recencyPenalty === 0) noveltyAdjustment += 0.03;
      }
    } else if (
      !triedBefore &&
      !isColdStart &&
      !isSkipped &&
      !isRecentlySeen &&
      (v3Normalized > 0.55 || tasteVectorScore > 0.55)
    ) {
      noveltyAdjustment += 0.04;
    }
    if (isRecentlySeen) {
      noveltyAdjustment -= 0.12;
    }
    if (isSkipped) {
      noveltyAdjustment -= 0.16;
    }

    const total =
      (isColdStart
        ? qualityPrior * 0.68 +
          cuisineBudgetScore * 0.18 +
          contextBonus +
          proximityTieBreak +
          noveltyAdjustment -
          recencyPenalty -
          selfContradictionPenalty
        : v3Normalized * (hasV3 ? 0.34 : 0) +
          tasteVectorScore * (hasTaste ? 0.44 : 0) +
          historyAffinityScore * 0.14 +
          cuisineBudgetScore * 0.08 +
          qualityPrior * (hasV3 && hasTaste ? 0.12 : 0.22) +
          contextBonus +
          proximityTieBreak +
          noveltyAdjustment -
          recencyPenalty -
          selfContradictionPenalty) + imageTieBreak;

    const reasonCandidates = buildGroundedReasonCandidates({
      dish,
      bite,
      profile: input.profile,
      preferenceState: input.preferenceState,
      v3PositiveReasons: v3Result.positiveReasons,
      foodHistory: input.foodHistory,
      slot: input.slot,
      cookingMethod: cookMethod,
      withinLearnedSlotBudget,
    });
    reasonCandidatesByDishId.set(dish.id, reasonCandidates);
    const reason = reasonCandidates[0];

    eligible.push({
      bite,
      dish,
      venue,
      breakdown: {
        total,
        v3PreferenceScore: v3Normalized,
        tasteVectorScore,
        historyAffinityScore,
        cuisineBudgetScore,
        qualityPrior,
        contextBonus,
        proximityTieBreak,
        imageTieBreak,
        recencyPenalty,
        noveltyAdjustment,
      },
      reason,
    });
  }

  eligible.sort((a, b) => {
    const diff = b.breakdown.total - a.breakdown.total;
    if (Math.abs(diff) > 1e-6) return diff;
    const ratingDiff = (b.dish.rating ?? 0) - (a.dish.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    const distDiff = (a.bite.distanceMeters ?? 1000) - (b.bite.distanceMeters ?? 1000);
    if (distDiff !== 0) return distDiff;
    return a.dish.id.localeCompare(b.dish.id);
  });

  // Stage 5: Soft-maximised diversity (never drops valid sparse picks just to force diversity).
  const selected: RankedTopPick[] = [];
  const selectedIds = new Set<string>();
  const shown = new Set(input.previousShownIds);
  const usedVenues = new Set<string>();
  const usedBrands = new Set<string>();
  const usedFamilies = new Set<string>();
  const usedCanonical = new Set<string>();
  let highSpicyCount = 0;

  const hasNonSpicyStrongAlternative = (pool: readonly RankedTopPick[]) =>
    pool.some(
      (item) =>
        !selectedIds.has(item.dish.id) &&
        !isHighSpicy(item.dish) &&
        item.breakdown.total >= (pool[0]?.breakdown.total ?? 0) - 0.25,
    );

  for (const allowRepeat of [false, true]) {
    const pool = eligible.filter((item) => shown.has(item.dish.id) === allowRepeat);
    // Preserve dish diversity even when a small area has just one stall or brand.
    // Only fill with another outlet's version of the same dish as a last resort.
    for (const diversity of ["stall", "family", "dish", "any"] as const) {
      for (const item of pool) {
        if (selected.length >= limit) break;
        if (selectedIds.has(item.dish.id)) continue;

        const brand = canonicalVenueBrand(item.venue.name) || item.venue.id;
        const family = getFoodFamilyKey(item.bite, item.dish);
        const canonical = canonicalDishKey(item.dish.name) || item.dish.id;
        const spicy = isHighSpicy(item.dish);

        if (diversity !== "any" && usedCanonical.has(canonical)) continue;
        if (diversity === "stall" || diversity === "family") {
          if (usedFamilies.has(family)) continue;
          if (spicy && highSpicyCount >= 2 && hasNonSpicyStrongAlternative(pool)) continue;
        }
        if (diversity === "stall" && (usedVenues.has(item.venue.id) || usedBrands.has(brand))) {
          continue;
        }

        selected.push(item);
        selectedIds.add(item.dish.id);
        usedVenues.add(item.venue.id);
        usedBrands.add(brand);
        usedFamilies.add(family);
        usedCanonical.add(canonical);
        if (spicy) highSpicyCount += 1;
      }
      if (selected.length >= limit) break;
    }
    if (selected.length >= limit) break;
  }

  const reasonsByDishId = assignDistinctSlateReasons(selected, reasonCandidatesByDishId);
  for (const item of selected) {
    item.reason = reasonsByDishId.get(item.dish.id);
  }

  return {
    eligible,
    selected,
    reasonsByDishId,
  };
}
