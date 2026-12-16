// Pure helpers for the search filter state that the results screen shows: how many filters are
// on, which dietary flags and price cap the "Closest to your taste" rail can honour, and which
// food group is open in the Filters sheet. Kept free of React and service imports so they can be
// tested on their own.

import type { DietaryFlag } from "@/types/domain";
import {
  BUDGET_FILTER,
  BUDGET_MAX_PRICE,
  DIETARY_FILTER_FLAGS,
  type BrowseFilterId,
} from "@/features/search/browseFilters";

/** The dietary flags the chips ask for (Halal, Vegetarian, Vegan), in chip order. */
export function dietaryFlagsForFilters(filters: readonly BrowseFilterId[]): DietaryFlag[] {
  const flags: DietaryFlag[] = [];
  for (const id of filters) {
    const flag = DIETARY_FILTER_FLAGS[id] as DietaryFlag | undefined;
    if (flag && !flags.includes(flag)) flags.push(flag);
  }
  return flags;
}

export interface TasteRailInput {
  mode: "dishes" | "stalls";
  /** A picked mall or hawker centre: the rail cannot keep to one building. */
  inPlace: boolean;
  /** Open now is on: the rail's dishes are not checked against the stalls' hours. */
  openNow: boolean;
  filters: readonly BrowseFilterId[];
  foodTypes: readonly string[];
  /** Dietary flags read out of the typed text ("vegan laksa"). */
  parsedDietary: readonly string[];
  /** A price cap read out of the typed text ("under $5"). */
  parsedMaxPrice?: number;
  /** The diner's saved dietary preferences. */
  preferences: readonly DietaryFlag[];
}

export interface TasteRailPlan {
  /** False when a filter is on that the rail cannot honour, so it would show the wrong dishes. */
  show: boolean;
  /** Every dietary flag the rail must keep to: saved preferences, typed words and chips. */
  dietary: DietaryFlag[];
  /** The lowest price cap on (the Under S$6 chip or a typed cap); dishes above it are hidden. */
  maxPrice?: number;
}

/**
 * What the "Closest to your taste" rail can show under the filters that are on. It reads the
 * taste slate, which takes dietary flags but no food types, cuisines or building, so the rail
 * hides itself when one of those is picked rather than show dishes the grid below leaves out.
 * Halal hides it too: the slate cannot tell confirmed Halal from unconfirmed tags.
 */
export function planTasteRail(input: TasteRailInput): TasteRailPlan {
  const dietary: DietaryFlag[] = [];
  const add = (flag: string) => {
    if (!dietary.includes(flag as DietaryFlag)) dietary.push(flag as DietaryFlag);
  };
  for (const flag of input.preferences) add(flag);
  for (const flag of input.parsedDietary) add(flag);
  for (const flag of dietaryFlagsForFilters(input.filters)) add(flag);

  const caps = [
    input.filters.includes(BUDGET_FILTER) ? BUDGET_MAX_PRICE : undefined,
    input.parsedMaxPrice,
  ].filter((cap): cap is number => cap !== undefined);
  const maxPrice = caps.length ? Math.min(...caps) : undefined;

  const halal = input.filters.includes("Halal") || input.parsedDietary.includes("halal");
  // Chips the slate cannot apply: food keywords (Noodles, Rice, picked types) and cuisines.
  const unsupportedChip = input.filters.some(
    (id) => id === "Noodles" || id === "Rice" || id === "Japanese" || id === "Western",
  );
  const show =
    input.mode === "dishes" &&
    !input.inPlace &&
    !input.openNow &&
    !halal &&
    !unsupportedChip &&
    input.foodTypes.length === 0;
  return { show, dietary, maxPrice };
}

/** Rail dishes within the price cap. A dish with no known price is left out while a cap is on. */
export function withinPriceCap<T extends { price?: number }>(
  dishes: readonly T[],
  maxPrice?: number,
): T[] {
  if (maxPrice === undefined) return [...dishes];
  return dishes.filter(
    (dish) => dish.price !== undefined && dish.price > 0 && dish.price <= maxPrice,
  );
}

export interface AppliedFilterInput {
  filters: readonly BrowseFilterId[];
  foodTypes: readonly string[];
  openNow: boolean;
  /** Filters read out of the typed text that are still on. */
  parsedPartCount: number;
}

/** Every filter on screen: chips, food types, Open now and the filters read out of the text. */
export function appliedFilterCount(input: AppliedFilterInput): number {
  return (
    input.filters.length + input.foodTypes.length + (input.openNow ? 1 : 0) + input.parsedPartCount
  );
}

/** "1 filter on", "3 filters on". */
export function appliedFilterSummary(count: number): string {
  return `${count} ${count === 1 ? "filter" : "filters"} on`;
}

/** Stored when the diner closes every group in the Filters sheet. */
export const NO_OPEN_FOOD_GROUP = "";

/**
 * The one food group whose types the Filters sheet lists. The group the diner opened last wins
 * while it is still shown; otherwise the most recently shown group opens, unless the diner closed
 * them all.
 */
export function expandedFoodGroup(
  shownGroups: readonly string[],
  openGroup: string | null,
): string | null {
  if (openGroup === NO_OPEN_FOOD_GROUP) return null;
  if (openGroup !== null && shownGroups.includes(openGroup)) return openGroup;
  return shownGroups.at(-1) ?? null;
}
