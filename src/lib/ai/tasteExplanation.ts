import { similarityScore } from "@/lib/ai/similarityScore";
import { isNeutralTasteVector } from "@/lib/ai/tasteEngine";
import { canShowTastePercent, tasteTrust } from "@/lib/ai/tasteTrust";
import type { DishSummary, TasteVector, UserProfile } from "@/types/domain";

export interface DishPalateExplanation {
  /** Short, plain-English reason (<= 6 words) why the user would like this dish. */
  headline: string;
  /** Up to 2 short palette match chips (e.g. "Spicy match", "Rich"). */
  chips: string[];
  /** Verified-only percentage match (null when taste tags are unverified or user has no palate). */
  matchPercent: number | null;
}

type TasteAxis = keyof TasteVector;

const AXIS_CHIP: Record<TasteAxis, string> = {
  spicy: "Spicy match",
  rich: "Rich & creamy",
  aromatic: "Aromatic",
  salty: "Savoury",
  sweet: "Sweet",
  sour: "Tangy",
};

const PAIR_HEADLINES: Partial<Record<`${TasteAxis}:${TasteAxis}`, string>> = {
  "rich:spicy": "Rich & spicy — your fav",
  "spicy:rich": "Rich & spicy — your fav",
  "aromatic:spicy": "Fiery & aromatic for you",
  "spicy:aromatic": "Fiery & aromatic for you",
  "rich:salty": "Rich, savoury comfort pick",
  "salty:rich": "Rich, savoury comfort pick",
  "aromatic:salty": "Fragrant & savoury for you",
  "salty:aromatic": "Fragrant & savoury for you",
  "sour:spicy": "Bright, spicy kick you like",
  "spicy:sour": "Bright, spicy kick you like",
  "rich:sweet": "Rich & sweet — your style",
  "sweet:rich": "Rich & sweet — your style",
};

const SINGLE_HEADLINES: Record<TasteAxis, string> = {
  spicy: "Spicy kick you love",
  rich: "Rich & comforting for you",
  aromatic: "Fragrant flavours you like",
  salty: "Savoury classic you enjoy",
  sweet: "Sweet notes you like",
  sour: "Bright & tangy for you",
};

const AXES: TasteAxis[] = ["spicy", "rich", "aromatic", "salty", "sweet", "sour"];

type ExplainableDish = Pick<DishSummary, "tasteVector" | "tasteConfidence"> & {
  rating?: number;
  reviewCount?: number;
  tags?: readonly string[];
};

type ExplainableProfile = Pick<UserProfile, "tasteVector"> & {
  hasSkippedTasteQuiz?: boolean;
};

/**
 * Produces a short, jargon-free explanation of why a dish fits the diner's taste palette.
 */
export function explainDishForPalate(
  dish: ExplainableDish,
  profile: ExplainableProfile | null | undefined,
  options?: { matchedSearchQuery?: string },
): DishPalateExplanation {
  if (options?.matchedSearchQuery?.trim()) {
    const label = options.matchedSearchQuery.trim();
    const matchPercent =
      canShowTastePercent(dish) && profile?.tasteVector
        ? Math.round(
            Math.max(0, Math.min(1, similarityScore(profile.tasteVector, dish.tasteVector))) * 100,
          )
        : null;
    return {
      headline: `Because you searched ${label}`,
      chips: [],
      matchPercent,
    };
  }
  const trust = tasteTrust(dish);
  const userVector = profile?.tasteVector;
  const hasPersonalPalate =
    Boolean(profile) && !profile?.hasSkippedTasteQuiz && !isNeutralTasteVector(userVector);

  if (!hasPersonalPalate || !userVector || trust === "unknown") {
    const rating = dish.rating ?? 0;
    // A rating of 0 or a count of 0 means nobody has rated it: never call that popular.
    const reviews = dish.reviewCount;
    return {
      headline:
        rating >= 4.4 && (reviews ?? 0) >= 10
          ? "Top-rated crowd favourite"
          : rating >= 4.0 && reviews !== 0
            ? "Highly rated by diners"
            : "Worth a first try",
      chips: [],
      matchPercent: null,
    };
  }

  const matchPercent = canShowTastePercent(dish)
    ? Math.round(Math.max(0, Math.min(1, similarityScore(userVector, dish.tasteVector))) * 100)
    : null;

  const sharedHigh = AXES.filter(
    (axis) => userVector[axis] >= 6.5 && dish.tasteVector[axis] >= 6.5,
  ).sort((a, b) => userVector[b] * dish.tasteVector[b] - userVector[a] * dish.tasteVector[a]);

  if (sharedHigh.length >= 2) {
    const [first, second] = sharedHigh;
    const headline =
      PAIR_HEADLINES[`${first}:${second}`] ??
      `${AXIS_CHIP[first].replace(" match", "")} & ${AXIS_CHIP[second].toLowerCase()}`;
    return {
      headline,
      chips: [AXIS_CHIP[first], AXIS_CHIP[second]],
      matchPercent,
    };
  }

  if (sharedHigh.length === 1) {
    const [only] = sharedHigh;
    return {
      headline: SINGLE_HEADLINES[only],
      chips: [AXIS_CHIP[only]],
      matchPercent,
    };
  }

  if (userVector.spicy <= 3.5 && dish.tasteVector.spicy <= 3.5) {
    return {
      headline: "Mild, easy on the spice",
      chips: ["Mild spice"],
      matchPercent,
    };
  }

  if (matchPercent !== null && matchPercent >= 78) {
    return {
      headline: "Matches your taste palette",
      chips: [],
      matchPercent,
    };
  }

  return {
    headline: "A balanced pick",
    chips: [],
    matchPercent,
  };
}
