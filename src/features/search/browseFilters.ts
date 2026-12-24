// Filter chips for the search results and browse grids, kept free of service imports so the
// deep-link parser can share the same allowlist.

// The price cap maps onto p_max_price in the catalog RPCs. "Open now" is not a catalog filter:
// release cards only carry venues.is_open (temporary closures, not opening hours). The results
// screen reads each shown stall's hours instead (features/search/openNowFilter.ts).
export const BUDGET_FILTER = "Under S$6";
export const BUDGET_MAX_PRICE = 6;
export const BROWSE_ALL_FILTER = "All";

/** The filter chips, in display order. Chips combine: Halal + Under S$6 + Noodles. */
export const BROWSE_FILTER_IDS = [
  BUDGET_FILTER,
  "Halal",
  "Vegetarian",
  "Vegan",
  "Japanese",
  "Western",
  "Noodles",
  "Rice",
] as const;
export type BrowseFilterId = (typeof BROWSE_FILTER_IDS)[number] | `Under S$${number}`;

const DYNAMIC_BUDGET_PATTERN = /^under s\$(\d+(?:\.\d+)?)$/i;

export function parseBudgetCapFromFilter(value: string): number | undefined {
  const match = DYNAMIC_BUDGET_PATTERN.exec(value.trim());
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export const CUISINE_FILTERS: ReadonlySet<string> = new Set(["Japanese", "Western"]);

/** Dietary chips and the dish dietary flag each one asks for (dish_dietary_flags slugs). */
export const DIETARY_FILTER_FLAGS: Readonly<Partial<Record<BrowseFilterId, string>>> = {
  Halal: "halal",
  Vegetarian: "vegetarian",
  Vegan: "vegan",
};

export function isBrowseFilterId(value: string): value is BrowseFilterId {
  return (
    (BROWSE_FILTER_IDS as readonly string[]).includes(value) ||
    parseBudgetCapFromFilter(value) !== undefined
  );
}

/**
 * Reads chip ids from a route or link value. One id or a comma-separated list; matching is
 * case-insensitive; anything that is not a chip (the old "Local" open-now chip, "Spicy") is
 * dropped, so only real chips are ever selected.
 */
export function parseFilterIds(value?: string): BrowseFilterId[] {
  if (!value) return [];
  const found: BrowseFilterId[] = [];
  for (const part of value.split(",")) {
    const trimmed = part.trim();
    const id = BROWSE_FILTER_IDS.find((option) => option.toLowerCase() === trimmed.toLowerCase());
    if (id) {
      if (!found.includes(id)) found.push(id);
      continue;
    }
    const dynamicCap = parseBudgetCapFromFilter(trimmed);
    if (dynamicCap !== undefined) {
      const normalized = `Under S$${Math.round(dynamicCap)}` as BrowseFilterId;
      if (!found.includes(normalized)) found.push(normalized);
    }
  }
  return found;
}

/** Tapping a chip adds or removes it; "All" clears every chip. */
export function toggleFilterId(
  selected: readonly BrowseFilterId[],
  id: string,
): readonly BrowseFilterId[] {
  if (id === BROWSE_ALL_FILTER) return [];
  if (!isBrowseFilterId(id)) return selected;
  return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
}
