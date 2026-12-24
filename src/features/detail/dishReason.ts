import { TASTE_DIMENSIONS } from "@/constants/taste";
import type { DishPalateExplanation } from "@/lib/ai/tasteExplanation";
import type { TasteTrust } from "@/lib/ai/tasteTrust";
import type { TasteVector } from "@/types/domain";

/** An axis at or above this is worth naming; below it the dish is not known for that taste. */
const NOTABLE_AXIS = 6;

export type DishReason = {
  /** "avoid": clashes with what the diner told us. "personal": a shared taste. "typical": only what the dish tastes like. */
  kind: "avoid" | "personal" | "typical";
  title: string;
  body?: string;
  matchPercent?: number;
  tastes: { label: string; fill: number }[];
  note?: string;
};

type Input = {
  tasteVector: TasteVector;
  /** How far the dish's taste tags are trusted (tasteTrust). */
  trust: TasteTrust;
  /** The estimate is good enough to show (MIN_DISPLAY_TASTE_CONFIDENCE), or diners confirmed it. */
  showTaste: boolean;
  hasPalate: boolean;
  palate: DishPalateExplanation;
  /** Score from the diner's own likes and dislikes; undefined until they have given any. */
  preference?: {
    avoided: boolean;
    matchPercent: number;
    positiveReasons: string[];
    penaltyReasons: string[];
  };
  /** Where the taste levels come from, e.g. "Based on diner ratings". */
  source: string;
};

/**
 * What the dish page may say about taste, from evidence only: a clash with the diner's own
 * preferences, then a taste they share with the dish, then what the dish tastes like. With none
 * of these it returns null, so the page never claims a fit it cannot explain.
 */
export function dishReason(input: Input): DishReason | null {
  const { palate, preference, tasteVector, trust } = input;
  const tasteKnown = trust !== "unknown" && input.showTaste;
  const tastes = tasteKnown
    ? TASTE_DIMENSIONS.map((axis) => ({ label: axis.label, score: tasteVector[axis.key] }))
        .filter((axis) => axis.score >= NOTABLE_AXIS)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map((axis) => ({ label: axis.label, fill: Math.min(1, axis.score / 10) }))
    : [];
  const note = tastes.length > 0 ? input.source : undefined;

  if (preference?.avoided) {
    return {
      kind: "avoid",
      title: "Not a match for your preferences",
      body: preference.penaltyReasons.join(" · ") || undefined,
      matchPercent: preference.matchPercent,
      tastes,
      note,
    };
  }
  if (preference && preference.positiveReasons.length > 0) {
    return {
      kind: "personal",
      title: "Why it suits you",
      body: preference.positiveReasons.join(" · "),
      matchPercent: trust === "verified" ? preference.matchPercent : undefined,
      tastes,
      note,
    };
  }
  if (input.hasPalate && trust !== "unknown" && palate.chips.length > 0) {
    return {
      kind: "personal",
      title: "Why it suits you",
      body: palate.headline,
      matchPercent: palate.matchPercent ?? undefined,
      tastes,
      note,
    };
  }
  if (tastes.length > 0) {
    return { kind: "typical", title: "What it tastes like", tastes, note };
  }
  return null;
}
