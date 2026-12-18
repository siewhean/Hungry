import { isUsableDiscoverImageUrl } from "@/features/discover/bites";
import {
  classifyDishCourse,
  classifyMealCourse,
  classifyVenueTier,
  getFoodFamilyKey,
  mealCourseScoreAdjustment,
  type DishCourseCategory,
  type VenueTier,
} from "@/features/discover/dishCourse";
import { forYouReason } from "@/features/discover/mallMode";
import {
  getCurrentMealSlot,
  mealSlotScoreBonus,
  type MealSlot,
} from "@/features/discover/mealTime";
import type { MealPeriod } from "@/features/discover/personalRails";
import {
  buildHomeScorer,
  freshSlotsFor,
  isUnprovenDish,
  qualityPoints,
  reserveFreshSlots,
} from "@/features/discover/rankingBalance";
import { decideTasteScore } from "@/features/discovery/decideForMeCandidates";
import { isDishSafe } from "@/lib/ai/dietaryGate";
import {
  DISTANCE_DECAY_FLOOR,
  distanceDecayFactor,
  hasPersonalTasteProfile,
} from "@/lib/ai/tasteEngine";
import type { Bite } from "@/lib/services/types";
import {
  IMPRESSION_FATIGUE_WINDOW_MS,
  type DishImpressionRecord,
} from "@/store/useFeedFeedbackStore";
import type { DietaryFlag, DishDetail, FoodOpenness, TasteVector } from "@/types/domain";

export type CoursePolicy = "foodFirst" | "teaTime" | "neutral";

export interface RecommendDishesOptions {
  tasteVector: TasteVector;
  dietaryFlags?: DietaryFlag[];
  likedDishes?: readonly DishDetail[];
  openness?: FoodOpenness;
  preferBuildingId?: string;
  /** Off by default: distance is a geofence boundary, not a sort penalty inside the area. */
  enableDistanceDecay?: boolean;
  sessionSeed?: number;
  coursePolicy?: CoursePolicy;
  recentlyShownDishIds?: ReadonlySet<string>;
  mealPeriod?: MealPeriod;
  /** Canonical 4-slot Singapore meal period. */
  mealSlot?: MealSlot;
  /** Real-time open state by venue id. */
  openStateByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
  recentImpressions?: Readonly<Record<string, DishImpressionRecord>>;
  now?: number;
  sessionLikedFamilies?: ReadonlySet<string>;
  reserveFresh?: boolean;
  limit?: number;
}

const STALL_WINDOW_SIZE = 6;
const TOP_SLOTS_STALL_CAP = 8;
const MAX_CONSECUTIVE_BUILDING = 2;
const MAX_CONSECUTIVE_TIER = 2;
const FOOD_FIRST_LEADING_SLOTS = 6;
const TREAT_CADENCE_INTERVAL = 6;
const DIVERSITY_LOOKAHEAD = 24;
const DIVERSITY_SCORE_BAND = 14;
const TIER_MIX_SCORE_BAND = 18;
const DEFAULT_JITTER_AMPLITUDE = 3;
const MAX_IMPRESSION_FATIGUE_PENALTY = 18;
const IMPRESSION_FATIGUE_STEP = 6;

/**
 * Deterministic hash jitter in [-amplitude, +amplitude] so dishes within the same
 * preference band rotate dynamically across sessions or pull-to-refresh without
 * violating taste alignment.
 */
export function sessionJitter(
  seed: number,
  dishId: string,
  amplitude = DEFAULT_JITTER_AMPLITUDE,
): number {
  if (!seed || amplitude <= 0) return 0;
  let hash = seed | 0;
  for (let i = 0; i < dishId.length; i += 1) {
    hash = Math.imul(hash ^ dishId.charCodeAt(i), 0x45d9f3b);
    hash ^= hash >>> 15;
  }
  hash = Math.imul(hash ^ (hash >>> 13), 0x1b873593);
  hash ^= hash >>> 16;
  const normalized = (hash >>> 0) / 0xffffffff; // [0, 1]
  return (normalized * 2 - 1) * amplitude;
}

function hasRealBiteImage(bite: Bite): boolean {
  return bite.imageSourceType !== "local_fallback" && isUsableDiscoverImageUrl(bite.photoUrl);
}

type ScoredCandidate = {
  bite: Bite;
  dish?: DishDetail;
  course: DishCourseCategory;
  venueTier: VenueTier;
  family: string;
  score: number;
};

function impressionFatiguePenalty(record: DishImpressionRecord | undefined, now: number): number {
  if (!record || record.count <= 0) return 0;
  const ageMs = Math.max(0, now - record.lastSeenAt);
  if (ageMs >= IMPRESSION_FATIGUE_WINDOW_MS) return 0;
  const decayRatio = 1 - ageMs / IMPRESSION_FATIGUE_WINDOW_MS;
  return (
    Math.min(MAX_IMPRESSION_FATIGUE_PENALTY, record.count * IMPRESSION_FATIGUE_STEP) * decayRatio
  );
}

function scoreCandidate(
  bite: Bite,
  dish: DishDetail | undefined,
  options: {
    hasPalate: boolean;
    tasteVector: TasteVector;
    homeScorer?: (dish: DishDetail, tasteMatch: number) => number;
    preferBuildingId?: string;
    enableDistanceDecay: boolean;
    sessionSeed: number;
    coursePolicy: CoursePolicy;
    recentlyShownDishIds?: ReadonlySet<string>;
    mealPeriod?: MealPeriod;
    mealSlot: MealSlot;
    openStateByVenueId?: ReadonlyMap<string, "open" | "unknown" | "closed">;
    recentImpressions?: Readonly<Record<string, DishImpressionRecord>>;
    now: number;
    sessionLikedFamilies?: ReadonlySet<string>;
  },
): ScoredCandidate {
  const course = classifyDishCourse(bite, dish, {
    breadIsMeal: options.mealPeriod === "breakfast" || options.coursePolicy === "teaTime",
  });
  const venueTier = classifyVenueTier(bite);
  const family = getFoodFamilyKey(bite, dish);

  let baseScore: number;
  if (dish && options.hasPalate) {
    const tasteScore = decideTasteScore(options.tasteVector, dish);
    baseScore = options.homeScorer ? options.homeScorer(dish, tasteScore) : tasteScore;
    // Taste-alignment tier anchor: strong matches stay ahead of weak matches even after fatigue/jitter.
    if (tasteScore >= 65) baseScore += 8;
    else if (tasteScore < 50) baseScore -= 10;
  } else {
    const ratingScore =
      bite.cravingCount > 0 && bite.rating > 0
        ? (bite.rating / 5) * 65 + qualityPoints(bite.rating, bite.cravingCount) * 2
        : 45;
    baseScore = ratingScore;
  }

  // Real dish photography gets a mild quality lift so photo-ready cards lead over fallbacks.
  if (hasRealBiteImage(bite)) {
    baseScore += 8;
  }

  // Distance decay is opt-in only; inside the area geofence, taste & context govern order.
  if (options.enableDistanceDecay) {
    const distanceMeters = dish?.distanceMeters ?? bite.distanceMeters;
    const decay =
      typeof distanceMeters === "number" && Number.isFinite(distanceMeters) && distanceMeters >= 0
        ? distanceDecayFactor(distanceMeters)
        : DISTANCE_DECAY_FLOOR;
    baseScore *= decay;
  }

  // Boost only when the user is explicitly inside a specific mall/hawker centre.
  if (options.preferBuildingId && bite.buildingId === options.preferBuildingId) {
    baseScore += 5;
  }

  // Real-time in-session pivot: lift food families the diner opened or saved this visit.
  if (options.sessionLikedFamilies?.has(family)) {
    baseScore += 5;
  }

  // Time-of-day meal relevance & main-meal priority (Breakfast/Lunch/Dinner/Supper).
  const mealBucket = classifyMealCourse(bite, dish);
  baseScore += mealCourseScoreAdjustment(mealBucket, options.mealSlot);
  baseScore += mealSlotScoreBonus(bite, dish, options.mealSlot);

  // Open-now awareness: boost confirmed-open stalls and heavily demote closed ones.
  const openState = options.openStateByVenueId?.get(bite.venueId);
  if (openState === "open") baseScore += 10;
  else if (openState === "closed") baseScore -= 50;

  // Course priority: keep drinks/desserts further down when general foodFirst policy applies.
  if (options.coursePolicy === "foodFirst") {
    if (course === "dessert") baseScore -= 22;
    else if (course === "drink") baseScore -= 28;
  } else if (options.coursePolicy === "teaTime") {
    if (course === "dessert" || course === "drink") baseScore += 6;
  }

  if (options.recentlyShownDishIds?.has(bite.dishId)) {
    baseScore -= 12;
  }

  // Cross-session 48h impression fatigue (TikTok/YouTube/Instagram style).
  baseScore -= impressionFatiguePenalty(options.recentImpressions?.[bite.dishId], options.now);

  baseScore += sessionJitter(options.sessionSeed, bite.dishId);

  return { bite, dish, course, venueTier, family, score: baseScore };
}

type DiversitySeed = {
  recentVenues: string[];
  topVenueSet: Set<string>;
  recentBuildings: string[];
  recentVenueTiers: VenueTier[];
  lastFamily: string;
  lastCourse: DishCourseCategory;
  foodSinceTreat: number;
  placedCount: number;
};

function diversifyCandidates(
  scored: ScoredCandidate[],
  coursePolicy: CoursePolicy,
  seed?: DiversitySeed,
): ScoredCandidate[] {
  if (scored.length <= 1) return scored;

  const remaining = [...scored];
  const result: ScoredCandidate[] = [];

  const recentVenues: string[] = seed ? [...seed.recentVenues] : [];
  const topVenueSet: Set<string> = seed ? new Set(seed.topVenueSet) : new Set();
  const recentBuildings: string[] = seed ? [...seed.recentBuildings] : [];
  const recentVenueTiers: VenueTier[] = seed ? [...seed.recentVenueTiers] : [];
  let lastFamily = seed?.lastFamily ?? "";
  let lastCourse: DishCourseCategory = seed?.lastCourse ?? "food";
  let foodSinceTreat = seed?.foodSinceTreat ?? 0;
  let placedCount = seed?.placedCount ?? 0;

  while (remaining.length > 0) {
    const topFood = remaining.find((item) => item.course === "food");
    const hasFoodRemaining = Boolean(topFood);
    const preferFoodOnly =
      coursePolicy === "foodFirst" &&
      hasFoodRemaining &&
      (placedCount < FOOD_FIRST_LEADING_SLOTS ||
        lastCourse !== "food" ||
        foodSinceTreat < TREAT_CADENCE_INTERVAL);

    const anchorScore = preferFoodOnly && topFood ? topFood.score : remaining[0].score;
    const lookahead = remaining.length;

    const pickIndex = (
      allowTreat: boolean,
      enforceStallWindow: boolean,
      enforceFamily: boolean,
      enforceBuildingSpread: boolean,
      enforceTierSpread: boolean,
    ): number => {
      let inspected = 0;
      for (let i = 0; i < lookahead; i += 1) {
        const candidate = remaining[i];
        if (!allowTreat && candidate.course !== "food") continue;
        inspected += 1;
        if (inspected > DIVERSITY_LOOKAHEAD) break;
        const bandLimit = enforceTierSpread ? TIER_MIX_SCORE_BAND : DIVERSITY_SCORE_BAND;
        if (inspected > 1 && anchorScore - candidate.score > bandLimit) break;
        if (enforceStallWindow) {
          if (placedCount < TOP_SLOTS_STALL_CAP && topVenueSet.has(candidate.bite.venueId)) {
            continue;
          }
          if (recentVenues.includes(candidate.bite.venueId)) continue;
        }
        if (
          enforceTierSpread &&
          recentVenueTiers.length >= MAX_CONSECUTIVE_TIER &&
          recentVenueTiers
            .slice(-MAX_CONSECUTIVE_TIER)
            .every((tier) => tier === candidate.venueTier)
        ) {
          continue;
        }
        if (
          enforceBuildingSpread &&
          candidate.bite.buildingId &&
          recentBuildings.length >= MAX_CONSECUTIVE_BUILDING &&
          recentBuildings
            .slice(-MAX_CONSECUTIVE_BUILDING)
            .every((id) => id === candidate.bite.buildingId)
        ) {
          continue;
        }
        if (enforceFamily && lastFamily && candidate.family === lastFamily) continue;
        return i;
      }
      return -1;
    };

    let chosenIndex = -1;
    if (preferFoodOnly) {
      chosenIndex = pickIndex(false, true, true, true, true);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, true, true, false, true);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, true, true, true, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, true, true, false, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, true, false, false, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, false, true, false, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(false, false, false, false, false);
    }

    if (chosenIndex === -1) {
      chosenIndex = pickIndex(true, true, true, true, true);
      if (chosenIndex === -1) chosenIndex = pickIndex(true, true, true, false, true);
      if (chosenIndex === -1) chosenIndex = pickIndex(true, true, true, false, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(true, true, false, false, false);
      if (chosenIndex === -1) chosenIndex = pickIndex(true, false, true, false, false);
      if (chosenIndex === -1) chosenIndex = 0;
    }

    const [chosen] = remaining.splice(chosenIndex, 1);
    result.push(chosen);

    recentVenues.push(chosen.bite.venueId);
    if (recentVenues.length > STALL_WINDOW_SIZE) {
      recentVenues.shift();
    }
    if (chosen.bite.buildingId) {
      recentBuildings.push(chosen.bite.buildingId);
      if (recentBuildings.length > MAX_CONSECUTIVE_BUILDING) {
        recentBuildings.shift();
      }
    }
    recentVenueTiers.push(chosen.venueTier);
    if (recentVenueTiers.length > MAX_CONSECUTIVE_TIER) {
      recentVenueTiers.shift();
    }
    if (placedCount < TOP_SLOTS_STALL_CAP) {
      topVenueSet.add(chosen.bite.venueId);
    }
    lastFamily = chosen.family;
    lastCourse = chosen.course;
    if (chosen.course === "food") {
      foodSinceTreat += 1;
    } else {
      foodSinceTreat = 0;
    }
    placedCount += 1;
  }

  return result;
}

/**
 * Ranks and diversifies bites for a diner based on their 6-axis taste profile,
 * liked-dish affinity, dietary safety, meal-period context, 48h impression fatigue,
 * food-over-drink/dessert priority, and session-seeded within-band variety.
 * Distance is used as an area geofence only — never as a sort penalty inside the zone.
 */
export function recommendBites(
  bites: readonly Bite[],
  dishById: ReadonlyMap<string, DishDetail>,
  options: RecommendDishesOptions,
): { bites: Bite[]; reasons: Map<string, string> } {
  if (bites.length === 0) {
    return { bites: [], reasons: new Map() };
  }

  const dietaryFlags = options.dietaryFlags ?? [];
  const safeBites =
    dietaryFlags.length > 0
      ? bites.filter((bite) => {
          const dish = dishById.get(bite.dishId);
          return dish ? isDishSafe(dish, dietaryFlags) : false;
        })
      : [...bites];

  const hasPalate = hasPersonalTasteProfile(options.tasteVector);
  const homeScorer =
    hasPalate && options.likedDishes
      ? buildHomeScorer(options.likedDishes, options.openness)
      : undefined;
  const enableDistanceDecay = options.enableDistanceDecay ?? false;
  const sessionSeed = options.sessionSeed ?? 0;
  const coursePolicy: CoursePolicy = options.coursePolicy ?? "foodFirst";
  const now = options.now ?? Date.now();

  const activeMealSlot: MealSlot =
    options.mealSlot ??
    (options.mealPeriod === "lateNight"
      ? "supper"
      : options.mealPeriod === "teaTime"
        ? "lunch"
        : (options.mealPeriod ?? getCurrentMealSlot()));
  const openSafeBites = options.openStateByVenueId
    ? safeBites.filter((bite) => options.openStateByVenueId?.get(bite.venueId) !== "closed")
    : safeBites;
  const candidateBites = openSafeBites.length >= 3 ? openSafeBites : safeBites;

  const scored = candidateBites
    .map((bite) =>
      scoreCandidate(bite, dishById.get(bite.dishId), {
        hasPalate,
        tasteVector: options.tasteVector,
        homeScorer,
        preferBuildingId: options.preferBuildingId,
        enableDistanceDecay,
        sessionSeed,
        coursePolicy,
        recentlyShownDishIds: options.recentlyShownDishIds,
        mealPeriod: options.mealPeriod,
        mealSlot: activeMealSlot,
        openStateByVenueId: options.openStateByVenueId,
        recentImpressions: options.recentImpressions,
        now,
        sessionLikedFamilies: options.sessionLikedFamilies,
      }),
    )
    .sort((a, b) => b.score - a.score);

  const diversified = diversifyCandidates(scored, coursePolicy);

  const shouldReserveFresh =
    options.reserveFresh !== false && diversified.some((c) => Boolean(c.dish));
  const withFresh = shouldReserveFresh
    ? reserveFreshSlots(
        diversified,
        (candidate) => (candidate.dish ? isUnprovenDish(candidate.dish) : false),
        freshSlotsFor(options.openness),
      )
    : diversified;

  const limited =
    typeof options.limit === "number" && options.limit >= 0
      ? withFresh.slice(0, options.limit)
      : withFresh;

  const reasons = new Map<string, string>();
  if (hasPalate) {
    for (const item of limited) {
      if (item.dish) {
        reasons.set(item.bite.dishId, forYouReason(item.dish, options.tasteVector));
      }
    }
  }

  return {
    bites: limited.map((item) => item.bite),
    reasons,
  };
}

/**
 * Append-only personalisation & diversification for newly fetched endless pages.
 * Never reorders `existingBites`; seeds the stall/building/family/course diversity window
 * from the tail of `existingBites` so the page boundary stays seamless.
 */
export function rankEndlessPageBites(
  newBites: readonly Bite[],
  existingBites: readonly Bite[],
  dishById: ReadonlyMap<string, DishDetail>,
  options: RecommendDishesOptions,
): Bite[] {
  const existingDishIds = new Set(existingBites.map((bite) => bite.dishId));
  const fresh = newBites.filter((bite) => !existingDishIds.has(bite.dishId));
  if (fresh.length === 0) return [];

  const dietaryFlags = options.dietaryFlags ?? [];
  const safeFresh =
    dietaryFlags.length > 0
      ? fresh.filter((bite) => {
          const dish = dishById.get(bite.dishId);
          return dish ? isDishSafe(dish, dietaryFlags) : false;
        })
      : fresh;

  if (safeFresh.length === 0) return [];

  const hasPalate = hasPersonalTasteProfile(options.tasteVector);
  const homeScorer =
    hasPalate && options.likedDishes
      ? buildHomeScorer(options.likedDishes, options.openness)
      : undefined;
  const enableDistanceDecay = options.enableDistanceDecay ?? false;
  const sessionSeed = options.sessionSeed ?? 0;
  const coursePolicy: CoursePolicy = options.coursePolicy ?? "foodFirst";
  const now = options.now ?? Date.now();

  const activeMealSlot: MealSlot =
    options.mealSlot ??
    (options.mealPeriod === "lateNight"
      ? "supper"
      : options.mealPeriod === "teaTime"
        ? "lunch"
        : (options.mealPeriod ?? getCurrentMealSlot()));

  const scored = safeFresh
    .map((bite) =>
      scoreCandidate(bite, dishById.get(bite.dishId), {
        hasPalate,
        tasteVector: options.tasteVector,
        homeScorer,
        preferBuildingId: options.preferBuildingId,
        enableDistanceDecay,
        sessionSeed,
        coursePolicy,
        recentlyShownDishIds: options.recentlyShownDishIds,
        mealPeriod: options.mealPeriod,
        mealSlot: activeMealSlot,
        openStateByVenueId: options.openStateByVenueId,
        recentImpressions: options.recentImpressions,
        now,
        sessionLikedFamilies: options.sessionLikedFamilies,
      }),
    )
    .sort((a, b) => b.score - a.score);

  const tail = existingBites.slice(-STALL_WINDOW_SIZE);
  const lastBite = tail[tail.length - 1];
  const lastDish = lastBite ? dishById.get(lastBite.dishId) : undefined;
  let foodSinceTreat = 0;
  for (let i = tail.length - 1; i >= 0; i -= 1) {
    const course = classifyDishCourse(tail[i], dishById.get(tail[i].dishId));
    if (course === "food") foodSinceTreat += 1;
    else break;
  }

  const seed: DiversitySeed = {
    recentVenues: tail.map((bite) => bite.venueId),
    topVenueSet: new Set(existingBites.slice(0, TOP_SLOTS_STALL_CAP).map((bite) => bite.venueId)),
    recentBuildings: tail
      .slice(-MAX_CONSECUTIVE_BUILDING)
      .map((bite) => bite.buildingId)
      .filter(Boolean),
    recentVenueTiers: tail.slice(-MAX_CONSECUTIVE_TIER).map((bite) => classifyVenueTier(bite)),
    lastFamily: lastBite ? getFoodFamilyKey(lastBite, lastDish) : "",
    lastCourse: lastBite ? classifyDishCourse(lastBite, lastDish) : "food",
    foodSinceTreat,
    placedCount: existingBites.length,
  };

  return diversifyCandidates(scored, coursePolicy, seed).map((item) => item.bite);
}

/**
 * Appends multiple immutable page chunks sequentially onto `prefix`.
 * Each page is ranked and diversified only within itself (seeded by the tail of the
 * preceding list), guaranteeing earlier cards NEVER jump or reorder when new pages arrive.
 */
export function appendRankedPages(
  prefix: readonly Bite[],
  pages: readonly (readonly Bite[])[],
  dishById: ReadonlyMap<string, DishDetail>,
  options: RecommendDishesOptions,
): Bite[] {
  if (pages.length === 0) return [...prefix];
  const result: Bite[] = [...prefix];
  for (const page of pages) {
    if (page.length === 0) continue;
    const rankedChunk = rankEndlessPageBites(page, result, dishById, options);
    if (rankedChunk.length > 0) {
      result.push(...rankedChunk);
    }
  }
  return result;
}
