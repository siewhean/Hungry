import {
  MEAL_SLOT_META,
  matchesMealSlot,
  mealSlotForSingaporeHour,
  type MealSlot,
} from "@/features/discover/mealTime";
import type { Bite } from "@/lib/services/types";

/**
 * Legacy type kept for callers that previously used "lateNight".
 * All time-of-day logic now delegates to the canonical 4-slot `mealTime.ts` engine.
 */
export type MealPeriod = "breakfast" | "lunch" | "teaTime" | "dinner" | "lateNight";

export function mealPeriodForHour(hour: number): MealPeriod {
  const slot = mealSlotForSingaporeHour(hour);
  return slot === "supper" ? "lateNight" : slot;
}

function toMealSlot(period: MealPeriod): MealSlot {
  if (period === "lateNight") return "supper";
  if (period === "teaTime") return "lunch";
  return period;
}

type MealRail = {
  title: string;
  seeAllLabel: string;
  /** Dish-name words that suit the time of day (<= 12 items). */
  keywords: readonly string[];
};

export const MEAL_RAILS: Record<Exclude<MealPeriod, "lateNight">, MealRail> = {
  breakfast: {
    title: MEAL_SLOT_META.breakfast.railTitle,
    seeAllLabel: MEAL_SLOT_META.breakfast.seeAllLabel,
    keywords: MEAL_SLOT_META.breakfast.keywords,
  },
  lunch: {
    title: MEAL_SLOT_META.lunch.railTitle,
    seeAllLabel: MEAL_SLOT_META.lunch.seeAllLabel,
    keywords: MEAL_SLOT_META.lunch.keywords,
  },
  teaTime: {
    title: MEAL_SLOT_META.lunch.railTitle,
    seeAllLabel: MEAL_SLOT_META.lunch.seeAllLabel,
    keywords: MEAL_SLOT_META.lunch.keywords,
  },
  dinner: {
    title: MEAL_SLOT_META.dinner.railTitle,
    seeAllLabel: MEAL_SLOT_META.dinner.seeAllLabel,
    keywords: MEAL_SLOT_META.dinner.keywords,
  },
};

/** The dishes whose course & name suit the part of the day, in the order given. */
export function bitesForMealPeriod(bites: readonly Bite[], period: MealPeriod): Bite[] {
  const slot = toMealSlot(period);
  return bites.filter((bite) => matchesMealSlot(bite, undefined, slot));
}

/** Words too common in dish names to mean "the same kind of food". */
const GENERIC_WORDS = new Set(["with", "and", "special", "set", "fried", "the", "style"]);

/**
 * Dishes of the same kind as one the diner saved or reviewed: the same name, or the same last
 * word ("Prawn Laksa" -> "Laksa"). The dish itself is left out.
 */
export function bitesLikeDish(bites: readonly Bite[], dishName: string): Bite[] {
  const target = dishName.trim().toLowerCase();
  if (!target) return [];
  const lastWord = target.split(/\s+/).pop() ?? "";
  const useLastWord = lastWord.length >= 4 && !GENERIC_WORDS.has(lastWord);
  return bites.filter((bite) => {
    const name = bite.dishName.toLowerCase();
    if (name === target) return false;
    return name.includes(target) || (useLastWord && name.split(/\s+/).includes(lastWord));
  });
}

/** "prawn laksa" -> "Prawn Laksa" (names are kept lower-case for matching). */
export function toTitleCase(value: string): string {
  return value.replace(/\b\w/g, (char) => char.toUpperCase());
}
