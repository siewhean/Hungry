import { classifyMealCourse } from "@/features/discover/dishCourse";
import type { Bite } from "@/lib/services/types";
import type { DishDetail } from "@/types/domain";
import { getSingaporeHour, getSingaporeMinutes } from "@/utils/operatingHours";

/** Canonical 4-slot Singapore (Asia/Singapore) meal clock. */
export type MealSlot = "breakfast" | "lunch" | "dinner" | "supper";

export type UsualMealTimes = Partial<Record<MealSlot, string>>;

export interface MealSlotMeta {
  slot: MealSlot;
  railTitle: string;
  top3Label: string;
  seeAllLabel: string;
  reasonTag: string;
  /** Capped at <= 12 keywords to respect SQL `catalog_raw_dishes_page` limit 12. */
  keywords: readonly string[];
}

export const MEAL_SLOT_META: Record<MealSlot, MealSlotMeta> = {
  breakfast: {
    slot: "breakfast",
    railTitle: "Breakfast picks",
    top3Label: "Breakfast",
    seeAllLabel: "See breakfast dishes",
    reasonTag: "Breakfast pick",
    keywords: [
      "kaya",
      "toast",
      "porridge",
      "congee",
      "prata",
      "nasi lemak",
      "chee cheong fun",
      "dim sum",
      "chwee kueh",
      "mee siam",
      "bee hoon",
      "pau",
    ],
  },
  lunch: {
    slot: "lunch",
    railTitle: "Lunch picks",
    top3Label: "Lunch",
    seeAllLabel: "See lunch dishes",
    reasonTag: "Lunch pick",
    keywords: [
      "chicken rice",
      "laksa",
      "noodle",
      "rice",
      "nasi",
      "briyani",
      "curry",
      "wanton",
      "ban mian",
      "yong tau foo",
      "ramen",
      "hor fun",
    ],
  },
  dinner: {
    slot: "dinner",
    railTitle: "Dinner ideas",
    top3Label: "Dinner",
    seeAllLabel: "See dinner dishes",
    reasonTag: "Dinner pick",
    keywords: [
      "bak kut teh",
      "zi char",
      "claypot",
      "hotpot",
      "satay",
      "curry",
      "briyani",
      "rice",
      "noodle",
      "laksa",
      "steak",
      "prawn",
    ],
  },
  supper: {
    slot: "supper",
    railTitle: "Supper spots open now",
    top3Label: "Supper",
    seeAllLabel: "See supper spots",
    reasonTag: "Supper pick",
    keywords: [
      "prata",
      "dim sum",
      "bak kut teh",
      "porridge",
      "noodle",
      "satay",
      "mala",
      "zi char",
      "soup",
      "burger",
      "rice",
      "murtabak",
    ],
  },
};

const SLOT_ORDER: readonly MealSlot[] = ["breakfast", "lunch", "dinner", "supper"];

const SLOT_PATTERNS: Record<MealSlot, readonly RegExp[]> = {
  breakfast: MEAL_SLOT_META.breakfast.keywords.map(
    (k) => new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
  ),
  lunch: MEAL_SLOT_META.lunch.keywords.map(
    (k) => new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
  ),
  dinner: MEAL_SLOT_META.dinner.keywords.map(
    (k) => new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
  ),
  supper: MEAL_SLOT_META.supper.keywords.map(
    (k) => new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i"),
  ),
};

/** Pure 4-slot Singapore clock: Breakfast (05-10), Lunch (11-16), Dinner (17-21), Supper (22-04). */
export function mealSlotForSingaporeHour(hour: number): MealSlot {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 17) return "lunch";
  if (hour >= 17 && hour < 22) return "dinner";
  return "supper";
}

const SGT_OFFSET_MS = 8 * 60 * 60 * 1000;
const SGT_MEAL_BOUNDARY_HOURS = [0, 5, 11, 17, 22, 24] as const;

/**
 * Exact UTC epoch ms of the next Singapore meal boundary (00:00, 05:00, 11:00, 17:00, or 22:00 SGT).
 */
export function nextSingaporeMealBoundaryMs(nowMs = Date.now()): number {
  const sgtMs = nowMs + SGT_OFFSET_MS;
  const sgtDate = new Date(sgtMs);
  const startOfSgtDayUtcMs =
    Date.UTC(sgtDate.getUTCFullYear(), sgtDate.getUTCMonth(), sgtDate.getUTCDate()) - SGT_OFFSET_MS;
  const sgtHour = sgtDate.getUTCHours();
  for (const h of SGT_MEAL_BOUNDARY_HOURS) {
    if (h > sgtHour) {
      return startOfSgtDayUtcMs + h * 60 * 60 * 1000;
    }
  }
  return startOfSgtDayUtcMs + 24 * 60 * 60 * 1000;
}

function parseClockMinutes(clock: string | undefined): number | null {
  if (!clock) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

/**
 * Current Singapore (`Asia/Singapore`) meal slot, gently honoring the user's onboarding
 * `usualMealTimes` within +/- 45 minutes of their stated meal time.
 */
export function getCurrentMealSlot(options?: {
  now?: Date;
  usualMealTimes?: UsualMealTimes;
}): MealSlot {
  const now = options?.now ?? new Date();
  const sgtHour = getSingaporeHour(now);
  const sgtTotalMins = getSingaporeMinutes(now);

  if (options?.usualMealTimes) {
    for (const slot of SLOT_ORDER) {
      const targetMins = parseClockMinutes(options.usualMealTimes[slot]);
      if (targetMins === null) continue;
      const diff = Math.abs(sgtTotalMins - targetMins);
      const wrapDiff = Math.min(diff, 1440 - diff);
      if (wrapDiff <= 45) return slot;
    }
  }

  return mealSlotForSingaporeHour(sgtHour);
}

export function getMealSlotMeta(slot: MealSlot): MealSlotMeta {
  return MEAL_SLOT_META[slot];
}

const FALSE_POSITIVE_RICE_CAKE_RE = /\b(rice\s*cake|mochi|tteok)\b/i;

/**
 * Whether a dish suits the given Singapore meal slot using course classification + guarded
 * keyword matching (preventing e.g. rice cake matching lunch/dinner `"rice"`).
 */
export function matchesMealSlot(
  bite: Pick<
    Bite,
    | "dishName"
    | "venueName"
    | "foodTypeTag"
    | "foodCategory"
    | "course"
    | "cuisineTags"
    | "sectionTags"
  >,
  dish: Partial<DishDetail> | undefined,
  slot: MealSlot,
): boolean {
  const bucket = classifyMealCourse(bite, dish);

  if (slot === "lunch" || slot === "dinner") {
    if (bucket === "dessert" || bucket === "drink" || bucket === "snack_bread") {
      return false;
    }
    if (bucket === "breakfast_staple") {
      return false;
    }
  } else if (slot === "breakfast") {
    if (bucket === "dessert") return false;
  } else if (slot === "supper") {
    if (bucket === "dessert" || bucket === "drink" || bucket === "snack_bread") {
      return false;
    }
  }

  const name = bite.dishName;
  if ((slot === "lunch" || slot === "dinner") && FALSE_POSITIVE_RICE_CAKE_RE.test(name)) {
    return false;
  }

  const text = `${name} ${bite.foodTypeTag ?? dish?.foodTypeTag ?? ""} ${
    bite.foodCategory ?? ""
  }`.toLowerCase();

  if (SLOT_PATTERNS[slot].some((pattern) => pattern.test(text))) {
    return true;
  }

  // Main meals generally fit lunch and dinner even if their specific name isn't in the 12 keywords.
  if ((slot === "lunch" || slot === "dinner") && bucket === "main_meal") {
    return true;
  }
  if (slot === "breakfast" && bucket === "breakfast_staple") {
    return true;
  }

  return false;
}

/** Score bonus/penalty for meal-slot fit in recommendation ranking. */
export function mealSlotScoreBonus(
  bite: Pick<
    Bite,
    | "dishName"
    | "venueName"
    | "foodTypeTag"
    | "foodCategory"
    | "course"
    | "cuisineTags"
    | "sectionTags"
  >,
  dish: Partial<DishDetail> | undefined,
  slot: MealSlot,
): number {
  const text = `${bite.dishName} ${bite.foodTypeTag ?? dish?.foodTypeTag ?? ""}`.toLowerCase();
  const keywordMatch = SLOT_PATTERNS[slot].some((pattern) => pattern.test(text));
  if (keywordMatch && matchesMealSlot(bite, dish, slot)) {
    return 10;
  }
  return matchesMealSlot(bite, dish, slot) ? 4 : -6;
}
