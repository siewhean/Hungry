import { WEB_BASE_URL } from "@/constants/links";
import {
  BROWSE_ALL_FILTER,
  CUISINE_FILTERS,
  DIETARY_FILTER_FLAGS,
  BUDGET_FILTER,
  BUDGET_MAX_PRICE,
  BROWSE_FILTER_IDS,
  isBrowseFilterId,
  parseBudgetCapFromFilter,
  parseFilterIds,
  toggleFilterId,
  type BrowseFilterId,
} from "@/features/search/browseFilters";
import { formatDistanceLabel } from "@/features/discovery/distanceLabel";
import {
  CATALOG_MATCH_COUNT_CAP,
  CATALOG_QUERY_MAX_CHARS,
  CATALOG_QUERY_MIN_CHARS,
  type CatalogPageRequest,
  type CatalogRawDishCard,
  type CatalogRawVenueCard,
  type CatalogSort,
} from "@/lib/services/catalog";
import { sanitizeSearchQuery } from "@/lib/security/inputSanitization";
import type { MoodSearchIntent } from "@/types/domain";
import { getVenueBrandKey } from "@/features/search/venueDedupe";

export type BrowseMode = "dishes" | "stalls";
export {
  BROWSE_ALL_FILTER,
  BROWSE_FILTER_IDS,
  BUDGET_FILTER,
  BUDGET_MAX_PRICE,
  CUISINE_FILTERS,
  isBrowseFilterId,
  parseFilterIds,
  toggleFilterId,
};
export type { BrowseFilterId };

// Noodles and Rice are food types, not cuisine tags (the tag vocabulary has "noodle", no
// "rice"), so they match dish food types and names by fragment instead.
const FOOD_KEYWORDS: Partial<Record<BrowseFilterId, readonly string[]>> = {
  Noodles: ["noodle", "mee", "ramen", "laksa", "bee hoon", "kway teow", "udon", "soba"],
  Rice: ["rice", "nasi", "briyani", "biryani", "donburi", "claypot"],
};

/** Browsing without text shows what is within this distance. */
export const BROWSE_RADIUS_METERS = 3_000;

export type BrowseSortId = "relevance" | "nearby" | "quality" | "price";

export const BROWSE_SORT_OPTIONS: readonly { id: BrowseSortId; label: string }[] = [
  { id: "relevance", label: "Top results" },
  { id: "nearby", label: "Nearest" },
  { id: "quality", label: "Top rated" },
  { id: "price", label: "Price: low to high" },
];

/** The label of the order the results are really in ("Top results" without text or personalization falls back). */
export function effectiveSortLabel(
  sort: BrowseSortId,
  hasQuery: boolean,
  inPlace = false,
  personalized = false,
): string {
  if (sort === "relevance" && (hasQuery || personalized)) return "Top results";
  const effective = effectiveSort(sort, hasQuery, inPlace);
  return BROWSE_SORT_OPTIONS.find((option) => option.id === effective)?.label ?? "Sort";
}

/**
 * Share links stay off until https://usehungry.com/search exists and /search is registered for
 * universal and app links (SEARCH-5 follow-up); until then a shared link would 404.
 */
export const SEARCH_SHARE_LINKS_LIVE: boolean = false;

/** Without typed text there is nothing to match, so "Best match" falls back to nearest. */
export function effectiveSort(sort: BrowseSortId, hasQuery: boolean, inPlace = false): CatalogSort {
  if (sort === "relevance" && !hasQuery) return inPlace ? "quality" : "nearby";
  return sort;
}

/** Typed text as sent to the catalog: markup out, whitespace collapsed, at most 80 characters. */
export function normalizeQuery(raw: string): string {
  return sanitizeSearchQuery(raw, CATALOG_QUERY_MAX_CHARS);
}

/** One character matches most of the catalog; the RPCs return nothing for it. */
export function isTooShortQuery(query: string): boolean {
  return query.length > 0 && query.length < CATALOG_QUERY_MIN_CHARS;
}

/** ~100 m buckets, so a GPS refresh that barely moves does not reset the list. */
export function roundCoordinate(value: number) {
  return Math.round(value * 1000) / 1000;
}

interface BrowseRequestInput {
  query: string;
  filters: readonly BrowseFilterId[];
  sort: BrowseSortId;
  coordinate: { latitude: number; longitude: number };
  cursor?: string;
  releaseId?: string;
  /** A mall, hawker centre or food court: lists its whole building, however far away. */
  buildingId?: string;
  /** Typed filters ("halal laksa under $5"): dietary flags and a price cap on top of the chips. */
  parsed?: { dietary: readonly string[]; maxPrice?: number };
  /** Food types picked from the release's most common ones; with the Noodles and Rice chips, any may match. */
  foodTypes?: readonly string[];
  /** What Claude read out of a plain-language query; it replaces the typed text in the request. */
  mood?: Pick<MoodSearchIntent, "keywords" | "dietaryFlags" | "maxPrice">;
}

/** A plain-language search ("something soupy and not too spicy") has at least two words. */
export function looksLikeMoodQuery(query: string) {
  return query.trim().split(/\s+/).length >= 2;
}

/** Only an answer with something the catalog can filter on is worth a second search. */
export function moodIntentIsUseful(intent: MoodSearchIntent | null): intent is MoodSearchIntent {
  return Boolean(
    intent && (intent.keywords.length > 0 || intent.dietaryFlags.length > 0 || intent.maxPrice),
  );
}

/** The note under the results, in the diner's terms: what was understood and that it is nearby. */
export function describeMoodResults(intent: Pick<MoodSearchIntent, "summary" | "keywords">) {
  const understood = intent.summary.trim() || intent.keywords.join(", ");
  return `We read your search as "${understood}", so these are matching dishes near you.`;
}

export function buildBrowseRequest(input: BrowseRequestInput): CatalogPageRequest {
  const mood = input.mood;
  // The typed words found nothing; the dish words Claude read out of them are matched instead.
  const query = mood ? "" : input.query.trim();
  const keywords = [
    ...input.filters.flatMap((id) => FOOD_KEYWORDS[id] ?? []),
    ...(input.foodTypes ?? []),
    ...(mood?.keywords ?? []),
  ];
  const dietaryFlags = new Set<string>([
    ...(input.parsed?.dietary ?? []),
    ...(mood?.dietaryFlags ?? []),
  ]);
  for (const id of input.filters) {
    const flag = DIETARY_FILTER_FLAGS[id];
    if (flag) dietaryFlags.add(flag);
  }
  // Dynamic budget chip (e.g. Under S$6 or onboarding maxDishBudget) and typed cap both apply: the lower one wins.
  const chipBudgetCaps = input.filters
    .map((id) => (id === BUDGET_FILTER ? BUDGET_MAX_PRICE : parseBudgetCapFromFilter(id)))
    .filter((cap): cap is number => cap !== undefined);
  const caps = [...chipBudgetCaps, input.parsed?.maxPrice, mood?.maxPrice].filter(
    (cap): cap is number => cap !== undefined,
  );
  return {
    query: query || undefined,
    coordinate: input.coordinate,
    buildingId: input.buildingId,
    radiusMeters: query || input.buildingId ? undefined : BROWSE_RADIUS_METERS,
    cursor: input.cursor,
    releaseId: input.cursor ? input.releaseId : undefined,
    limit: 24,
    sort: effectiveSort(input.sort, Boolean(query), Boolean(input.buildingId)),
    dietaryFlags: [...dietaryFlags],
    cuisineTags: input.filters
      .filter((id) => CUISINE_FILTERS.has(id))
      .map((id) => id.toLowerCase()),
    foodKeywords: keywords,
    maxPrice: caps.length ? Math.min(...caps) : undefined,
  };
}

/** "120 m" under a kilometre, "2.4 km" above. */
export function formatBrowseDistance(meters: number) {
  return formatDistanceLabel(meters) ?? `${Math.round(meters)} m`;
}

export type BrowseItem = CatalogRawDishCard | CatalogRawVenueCard;
export type StallRow = CatalogRawVenueCard & { extraOutlets: number };

/**
 * Cards merge only on a real brand signal, never on the name: the same venue id (a row repeated
 * across pages) or, once venue cards carry one, a shared logo file. The first (best-ranked) card
 * is kept, and `extraOutlets` counts the other buildings the brand appears in. Raw venue cards
 * carry no logo today, so every distinct stall keeps its own card.
 */
export function mergeStallOutlets(
  stalls: readonly (CatalogRawVenueCard & { logoUrl?: string })[],
): StallRow[] {
  const groups = new Map<string, { row: StallRow; buildings: Set<string> }>();
  const order: string[] = [];
  for (const stall of stalls) {
    const key = getVenueBrandKey({ id: stall.id, logoUrl: stall.logoUrl });
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        row: { ...stall, extraOutlets: 0 },
        buildings: new Set([stall.buildingId]),
      });
      order.push(key);
      continue;
    }
    if (!group.buildings.has(stall.buildingId)) {
      group.buildings.add(stall.buildingId);
      group.row.extraOutlets += 1;
    }
  }
  return order.map((key) => (groups.get(key) as { row: StallRow }).row);
}

function priceLabel(price?: number) {
  return price !== undefined ? `S$${price.toFixed(2)}` : undefined;
}

function ratingLabel(rating?: number, reviewCount?: number) {
  if (!rating || !reviewCount) return undefined;
  return `${rating.toFixed(1)} from ${reviewCount} ${reviewCount === 1 ? "review" : "reviews"}`;
}

/** "Laksa, Sungei Road Laksa, Maxwell Food Centre, S$5.00, 450 m" for screen readers. */
export function cardAccessibilityLabel(mode: BrowseMode, item: BrowseItem): string {
  const distance =
    item.distanceMeters !== undefined ? formatBrowseDistance(item.distanceMeters) : undefined;
  if (mode === "dishes") {
    const dish = item as CatalogRawDishCard;
    return [
      dish.name,
      dish.venueName,
      dish.buildingName,
      priceLabel(dish.price),
      ratingLabel(dish.rating, dish.reviewCount),
      distance,
    ]
      .filter(Boolean)
      .join(", ");
  }
  const stall = item as StallRow;
  const topDishRating = ratingLabel(stall.qualityRating, stall.qualityReviewCount);
  return [
    stall.name,
    stall.buildingName,
    topDishRating ? `top dish ${topDishRating}` : undefined,
    stallCardDetail(stall),
    stall.menuCount > 0
      ? `${stall.menuCount} ${stall.menuCount === 1 ? "dish" : "dishes"}`
      : undefined,
    stall.extraOutlets
      ? `${stall.extraOutlets} more ${stall.extraOutlets === 1 ? "outlet" : "outlets"}`
      : undefined,
    distance,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The stall card's price line: the typical price of its mains ("Mains around S$5.00").
 * Drinks, sides, and individual matched menu items are not shown here.
 */
export function stallCardDetail(stall: CatalogRawVenueCard): string | undefined {
  const mains = priceLabel(stall.mainPrice);
  return mains ? `Mains around ${mains}` : undefined;
}

/** The stall card's photo: its logo, else its own photo, else the dish that matched the query, else its top dish. */
export function stallCardImage(stall: CatalogRawVenueCard): string | undefined {
  return (
    stall.logoUrl ??
    stall.imageUrl ??
    stall.matchedDish?.imageUrl ??
    stall.representativeDish?.imageUrl
  );
}

/** The card's second line: "Stall · Hawker centre" for dishes, the hawker centre for stalls. */
export function cardSubtitle(mode: BrowseMode, item: BrowseItem): string {
  if (mode === "dishes") {
    const dish = item as CatalogRawDishCard;
    return dish.buildingName ? `${dish.venueName} · ${dish.buildingName}` : dish.venueName;
  }
  const stall = item as CatalogRawVenueCard;
  return stall.buildingName ?? "";
}

/** The rating pill: "4.5 (120)", only when there is a rating and at least one review. */
export function ratingPillText(rating?: number, reviewCount?: number): string | undefined {
  if (!rating || !reviewCount) return undefined;
  return `${rating.toFixed(1)} (${reviewCount})`;
}

/**
 * The line above the grid: "12 dishes within 3 km", "24 stalls at Maxwell Food Centre",
 * "5 dishes in Singapore", or just the count for typed text.
 */
export function describeResultsSummary(input: {
  count: number;
  mode: BrowseMode;
  hasQuery: boolean;
  /** The text searched for, echoed back: "1 dish for “laksa”". */
  query?: string;
  placeName?: string;
  widened: boolean;
  /** Location is off, so "near" means near the centre of Singapore, not near the diner. */
  fromCentre?: boolean;
  /** Open now is on: shown instead of `count`, which holds closed stalls too. */
  openNow?: { count: number; more: boolean };
}): string {
  const found = input.openNow
    ? describeOpenNowCount(input.openNow.count, input.mode, input.openNow.more)
    : describeMatchCount(input.count, input.mode);
  const count = input.hasQuery && input.query ? `${found} for “${input.query}”` : found;
  if (input.placeName !== undefined) return `${count} at ${input.placeName}`;
  if (input.hasQuery) return count;
  if (input.widened) return `${count} in Singapore`;
  return `${count} ${input.fromCentre ? "near central Singapore" : "within 3 km"}`;
}

/** "12 dishes", "1 stall", "100+ dishes"; the server caps the count at 100. */
export function describeMatchCount(count: number, mode: BrowseMode): string {
  const [one, many] = mode === "dishes" ? ["dish", "dishes"] : ["stall", "stalls"];
  if (count <= 0) return `No ${many}`;
  if (count >= CATALOG_MATCH_COUNT_CAP) return `${CATALOG_MATCH_COUNT_CAP}+ ${many}`;
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/** "3 stalls open now", or "3+ stalls open now" while there are more pages to check. */
function describeOpenNowCount(count: number, mode: BrowseMode, more: boolean): string {
  const [one, many] = mode === "dishes" ? ["dish", "dishes"] : ["stall", "stalls"];
  if (more) return `${count}+ ${many} open now`;
  return `${count} ${count === 1 ? one : many} open now`;
}

/** A shareable link to this search: https://usehungry.com/search?q=&filter=&mode=&place=&sort= */
export function buildSearchShareUrl(input: {
  query: string;
  filters: readonly BrowseFilterId[];
  mode: BrowseMode;
  place?: { id: string; name: string };
  sort?: BrowseSortId;
}): string {
  const params = new URLSearchParams();
  if (input.query) params.set("q", input.query);
  if (input.filters.length) params.set("filter", input.filters.join(","));
  params.set("mode", input.mode);
  if (input.place) {
    params.set("place", input.place.id);
    params.set("placeName", input.place.name);
  }
  if (input.sort && input.sort !== "relevance") params.set("sort", input.sort);
  return `${WEB_BASE_URL}/search?${params.toString()}`;
}
