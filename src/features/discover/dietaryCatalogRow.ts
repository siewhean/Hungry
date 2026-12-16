/**
 * The Home row of dietary dishes read from the catalogue ("Vegetarian dishes near you"): when it
 * reads, what it asks for, what See all can carry, and how repeated dishes fold into one.
 */
import { describeDietaryNeeds } from "@/features/discover/homeFilters";
import type { HomeChipId } from "@/features/discover/homeChipFilter";
import { foodGroupOf } from "@/features/search/foodTypeGroups";
import type { Bite } from "@/lib/services/types";

const TREAT_FOOD_GROUPS = new Set(["Bakery & Desserts", "Drinks"]);

/** A cake, pastry, dessert or drink, by its labelled food group (or its type's group). */
export function isTreatBite(bite: Pick<Bite, "foodCategory" | "foodTypeTag">): boolean {
  const group = bite.foodCategory ?? (bite.foodTypeTag ? foodGroupOf(bite.foodTypeTag) : null);
  return group ? TREAT_FOOD_GROUPS.has(group) : false;
}

/** The dietary tags the catalogue indexes; other needs cannot be asked of it. */
export const CATALOGUE_DIETARY_FLAGS = ["halal", "vegetarian", "vegan"] as const;
type CatalogueDietaryFlag = (typeof CATALOGUE_DIETARY_FLAGS)[number];
const isCatalogueFlag = (flag: string): flag is CatalogueDietaryFlag =>
  (CATALOGUE_DIETARY_FLAGS as readonly string[]).includes(flag);

/** Chips the row can sit beside: every other chip already narrows Home to something else. */
const ROW_CHIPS: ReadonlySet<HomeChipId> = new Set(["vegetarian", "cheap", "dietary"]);

export type DietaryCatalogRowPlan = {
  /** Sent to the catalogue: only tags it indexes, so it never returns nothing for an unknown one. */
  serverFlags: CatalogueDietaryFlag[];
  /** Every need the row meets: the chip's and the saved ones. */
  needs: string[];
  /** Needs the catalogue cannot be asked for, checked on each dish it returns instead. */
  clientNeeds: string[];
  /** The Under S$5 chip is on too. */
  cheap: boolean;
};

/**
 * When the row reads, and what for. It reads for the Vegetarian chip, or for the Dietary needs
 * chip when the saved needs include halal, vegetarian or vegan. Any other chip, or saved needs
 * the catalogue does not index (no pork, no nuts, keto), mean no extra read.
 */
export function planDietaryCatalogRow(
  chipIds: readonly HomeChipId[],
  savedNeeds: readonly string[],
): DietaryCatalogRowPlan | null {
  if (chipIds.length === 0 || !chipIds.every((id) => ROW_CHIPS.has(id))) return null;
  const needs = [
    ...new Set([
      ...(chipIds.includes("vegetarian") ? ["vegetarian"] : []),
      ...(chipIds.includes("dietary") ? savedNeeds : []),
    ]),
  ];
  let serverFlags = needs.filter(isCatalogueFlag);
  // Vegan is the stricter tag: asking for both would miss vegan dishes not also tagged vegetarian.
  if (serverFlags.includes("vegan")) serverFlags = serverFlags.filter((f) => f !== "vegetarian");
  if (serverFlags.length === 0) return null;
  return {
    serverFlags,
    needs,
    clientNeeds: needs.filter((need) => !isCatalogueFlag(need)),
    cheap: chipIds.includes("cheap"),
  };
}

/** The dish list's dietary chips, by the tag each asks for (see search/browseFilters). */
const DISH_LIST_FILTERS: Readonly<Record<CatalogueDietaryFlag, string>> = {
  halal: "Halal",
  vegetarian: "Vegetarian",
  vegan: "Vegan",
};

/**
 * The dish list filter See all opens with, or null when the list cannot show the same dishes: a
 * need it has no chip for, or the Under S$5 cap (its own cap is S$6, which would show more).
 */
export function dietaryRowSeeAllFilter(plan: DietaryCatalogRowPlan): string | null {
  if (plan.cheap) return null;
  if (!plan.needs.every(isCatalogueFlag)) return null;
  const filters = plan.needs.filter(isCatalogueFlag).map((flag) => DISH_LIST_FILTERS[flag]);
  return filters.length ? filters.join(",") : null;
}

/**
 * A short title, with several needs moved to a line under it: "Halal · Vegan +1 dishes near you"
 * read like a count and wrapped onto two lines.
 */
export function dietaryRowTitle(plan: DietaryCatalogRowPlan): { title: string; subtitle?: string } {
  const cheap = plan.cheap ? "Under S$5" : undefined;
  if (plan.needs.length === 1) {
    return { title: `${describeDietaryNeeds(plan.needs)} dishes near you`, subtitle: cheap };
  }
  const needs = describeDietaryNeeds(plan.needs);
  return {
    title: "Dishes for your needs",
    subtitle: cheap ? `${needs} · ${cheap}` : needs,
  };
}

const NOT_LETTER_OR_DIGIT = /[^\p{L}\p{N}]+/gu;
const HAS_LOWER_CASE = /\p{Ll}/u;

/** The same dish under two spellings ("Veggie Delite" and "VEGGIE DELITE™") at one stall. */
export function stallDishKey(bite: Pick<Bite, "venueId" | "dishName">): string {
  return `${bite.venueId}:${bite.dishName.toLowerCase().replace(NOT_LETTER_OR_DIGIT, "")}`;
}

/**
 * Some menus list one dish twice: keep it once per stall, in the first copy's place, preferring
 * the copy whose name is not all capitals (the same rule as the server's dish cleanup).
 */
export function dedupeStallDishes<T extends Pick<Bite, "venueId" | "dishName">>(
  bites: readonly T[],
): T[] {
  const kept: T[] = [];
  const indexByKey = new Map<string, number>();
  for (const bite of bites) {
    const key = stallDishKey(bite);
    const index = indexByKey.get(key);
    if (index === undefined) {
      indexByKey.set(key, kept.length);
      kept.push(bite);
    } else if (!HAS_LOWER_CASE.test(kept[index].dishName) && HAS_LOWER_CASE.test(bite.dishName)) {
      kept[index] = bite;
    }
  }
  return kept;
}

/** In a mall or food centre, that place's dishes lead; the rest keep their nearest-first order. */
export function placeDishesFirst<T extends Pick<Bite, "buildingId">>(
  bites: readonly T[],
  placeId: string | undefined,
): T[] {
  if (!placeId) return [...bites];
  return [
    ...bites.filter((bite) => bite.buildingId === placeId),
    ...bites.filter((bite) => bite.buildingId !== placeId),
  ];
}
