/**
 * What each Home chip keeps, as pure functions, so every chip can be tested on its own and the
 * screen, the hook and the dietary catalogue row all apply the same rules.
 */
import { isLateNightDish } from "@/features/discover/bites";
import {
  getHomeCategory,
  matchesHomeCategory,
  type HomeCategoryId,
} from "@/features/discover/homeCategories";
import { HOME_CHEAP_PRICE_LIMIT } from "@/features/discover/homeFilters";
import { foodGroupOf } from "@/features/search/foodTypeGroups";
import type { DietaryFlag, DishDetail, HalalStatus } from "@/types/domain";

/** Chips that keep one kind of food: the dish or stall names it. */
export const CATEGORY_CHIP_IDS = [
  "noodles",
  "rice",
  "soup",
  "dessert",
  "drinks",
  "breakfast",
  "western",
] as const satisfies readonly HomeCategoryId[];
export type CategoryChipId = (typeof CATEGORY_CHIP_IDS)[number];

/** Every chip under the Home search bar. */
export type HomeChipId =
  | "dietary"
  | "spicy"
  | "halal"
  | "late"
  | "cheap"
  | "vegetarian"
  | CategoryChipId;

/** The chips after Dietary needs, in their usual order. */
export const HOME_INTENT_CHIPS: readonly { id: Exclude<HomeChipId, "dietary">; label: string }[] = [
  { id: "spicy", label: "Spicy" },
  { id: "halal", label: "Halal" },
  { id: "late", label: "Late night" },
  { id: "cheap", label: "Under S$5" },
  { id: "vegetarian", label: "Vegetarian" },
  ...CATEGORY_CHIP_IDS.map((id) => ({ id, label: getHomeCategory(id).chipLabel })),
];

export const isCategoryChip = (id: string): id is CategoryChipId =>
  (CATEGORY_CHIP_IDS as readonly string[]).includes(id);

/** A dish's halal promise: the dish page's own answer first, then the dietary tag. */
type DietaryFacts = {
  dietaryFlags: readonly string[];
  halalStatus?: HalalStatus;
};

/**
 * A need is also met by a stricter tag: a vegan dish is vegetarian, a halal or vegetarian dish
 * has no pork, and so on. Needs not listed here need their own tag.
 */
const MET_ALSO_BY: Partial<Record<DietaryFlag, readonly DietaryFlag[]>> = {
  vegetarian: ["vegan"],
  pescatarian: ["vegetarian", "vegan"],
  pork_free: ["halal", "vegetarian", "vegan"],
  beef_free: ["vegetarian", "vegan"],
  fish_free: ["vegetarian", "vegan"],
  shellfish_free: ["vegetarian", "vegan"],
  mollusc_free: ["vegetarian", "vegan"],
  dairy_free: ["vegan"],
  egg_free: ["vegan"],
};

/** Halal only when the dish says so: halal status "yes", or the halal tag without a "no". */
export function isHalalDish(dish: DietaryFacts | undefined): boolean {
  if (!dish || dish.halalStatus === "no") return false;
  return dish.halalStatus === "yes" || dish.dietaryFlags.includes("halal");
}

function hasTag(dish: DietaryFacts, flag: DietaryFlag): boolean {
  return flag === "halal" ? isHalalDish(dish) : dish.dietaryFlags.includes(flag);
}

/** True when the dish meets one saved need, by its own tag or a stricter one. */
export function dishMeetsDietaryNeed(dish: DietaryFacts | undefined, need: string): boolean {
  if (!dish) return false;
  const flag = need as DietaryFlag;
  if (hasTag(dish, flag)) return true;
  return (MET_ALSO_BY[flag] ?? []).some((stricter) => hasTag(dish, stricter));
}

/** True when the dish meets every saved need (no needs: every dish). */
export function dishMeetsDietaryNeeds(
  dish: DietaryFacts | undefined,
  needs: readonly string[],
): boolean {
  if (needs.length === 0) return true;
  return needs.every((need) => dishMeetsDietaryNeed(dish, need));
}

/** What the chip test needs to know besides the dish. */
export type HomeChipContext = {
  /** The diner's saved needs, applied by the Dietary needs chip. */
  dietaryPreferences: readonly string[];
  /** Opening hours of the dish's stall, for the late-night chip. */
  venueHours?: string;
  /** Extra words that describe the dish (its card caption, the stall name), for the kind chips. */
  textParts?: readonly string[];
};

function searchText(dish: DishDetail | undefined, textParts: readonly string[] = []): string {
  return [dish?.name, dish?.venueName, dish?.tasteTags.join(" "), dish?.priceRange, ...textParts]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** True when one chip keeps the dish. */
export function matchesHomeChip(
  chipId: HomeChipId,
  dish: DishDetail | undefined,
  context: HomeChipContext,
  text: () => string = () => searchText(dish, context.textParts),
): boolean {
  switch (chipId) {
    case "dietary":
      // A card with no dish behind it cannot promise anything, so it stays out.
      return Boolean(dish) && dishMeetsDietaryNeeds(dish, context.dietaryPreferences);
    case "halal":
      // Structured answers only: text matching let "non-halal" through.
      return isHalalDish(dish);
    case "spicy":
      return Boolean(dish && dish.tasteVector.spicy >= 6) || text().includes("spicy");
    case "late":
      // Same rule as the late-night rail: the stall's hours run past 22:00.
      return isLateNightDish(dish, context.venueHours);
    case "cheap":
      return Boolean(dish && dish.price > 0 && dish.price < HOME_CHEAP_PRICE_LIMIT);
    case "vegetarian":
      // Structured tag only, like Halal: "vegetarian" in a name is not a promise. Drinks are
      // left out so the chip shows food, as the dish list does (owner, 2026-12-16).
      return Boolean(
        dish &&
        dishMeetsDietaryNeed(dish, "vegetarian") &&
        !(dish.foodTypeTag && foodGroupOf(dish.foodTypeTag) === "Drinks"),
      );
    default:
      return isCategoryChip(chipId) ? matchesHomeCategory(chipId, text()) : true;
  }
}

/** True when every chip that is on keeps the dish (no chips: every dish). */
export function matchesHomeChips(
  chipIds: Iterable<HomeChipId>,
  dish: DishDetail | undefined,
  context: HomeChipContext,
): boolean {
  let cachedText: string | null = null;
  const text = () => (cachedText ??= searchText(dish, context.textParts));
  for (const chipId of chipIds) {
    if (!matchesHomeChip(chipId, dish, context, text)) return false;
  }
  return true;
}

/** Any chip on: every Home rail, the Top 3 card and the stall lists are filtered. */
export function isHomeFilterOn(chipIds: readonly HomeChipId[]): boolean {
  return chipIds.length > 0;
}

/**
 * A chip other than Dietary needs is on. Dietary needs alone filters quietly and keeps the
 * curated rails at their usual size; any other chip narrows Home to what matches.
 */
export function isHomeChipNarrowing(chipIds: readonly HomeChipId[]): boolean {
  return chipIds.some((id) => id !== "dietary");
}
