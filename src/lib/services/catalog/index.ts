import { repairCatalogueText } from "@/lib/services/catalogText";
import { canReadPublicCatalogAsGuest } from "@/lib/services/catalogReads";
import { toPriceBasis } from "@/features/detail/priceBasis";
import type { PriceBasis, TasteVector } from "@/types/domain";
import {
  getGuestSupabaseClient,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/services/supabase/client";
import { isRetryableReadFailure, READ_TIMEOUT_MS } from "@/lib/services/networkPolicy";
import {
  isRequestAbortedError,
  RequestAbortedError,
  throwIfRequestAborted,
} from "@/lib/services/requestAborted";
import { shareAbortableInFlight } from "@/lib/services/supabase/shareInFlight";
import {
  sanitizeCatalogCardImageUrl,
  sanitizeCatalogMediaUrl,
  type ServerFilteredCardImageRpc,
} from "./media";

export type CatalogVerificationStatus = "raw" | "verified" | "approved";
/** "price" lists the cheapest first; dishes and stalls without a price come last. */
export type CatalogSort = "nearby" | "relevance" | "quality" | "price";
export type CatalogErrorKind =
  | "authentication_required"
  | "session_invalid"
  | "authorization"
  | "configuration"
  | "contract"
  | "network"
  | "rpc"
  | "release_expired"
  | "rate_limited"
  | "unavailable";

/** Pages served from the bundled offline copy (the Excel fallback) carry this release id. */
export const CATALOG_OFFLINE_RELEASE_ID = "excel-fallback-v1";

/** Typed text shorter than this is not searched (the RPCs return an empty page); longer is cut. */
export const CATALOG_QUERY_MIN_CHARS = 2;
export const CATALOG_QUERY_MAX_CHARS = 80;
/** The server counts matches up to this many, so "100" means "100 or more". */
export const CATALOG_MATCH_COUNT_CAP = 100;

export interface CatalogCoordinate {
  latitude: number;
  longitude: number;
}

export interface CatalogPageRequest {
  query?: string;
  coordinate?: CatalogCoordinate;
  radiusMeters?: number;
  cuisineTags?: string[];
  dietaryFlags?: string[];
  /** Food-type or dish-name fragments, any of which may match (the Noodles and Rice chips). */
  foodKeywords?: string[];
  buildingTypes?: string[];
  /** Keeps only this building's stalls and dishes (a mall, hawker centre or food court). */
  buildingId?: string;
  maxPrice?: number;
  openOnly?: boolean;
  sort?: CatalogSort;
  cursor?: string;
  releaseId?: string;
  limit?: number;
}

export interface CatalogPage<T> {
  items: T[];
  nextCursor?: string;
  releaseId: string;
  /** Matches for the request, capped at CATALOG_MATCH_COUNT_CAP; absent from local data. */
  matchCount?: number;
  halalUnconfirmedCount?: number;
  totals: {
    venues: number;
    dishes: number;
  };
}

export interface CatalogRawMedia {
  url: string;
  sourceUrl?: string;
  rightsStatus: string;
  approvedForDisplay: boolean;
  sortOrder: number;
}

export interface CatalogRawDishCard {
  id: string;
  venueId: string;
  buildingId: string;
  name: string;
  venueName: string;
  buildingName?: string;
  buildingType?: string;
  description?: string;
  price?: number;
  priceRange?: string;
  /** Where the price came from (counter / menu / delivery); undefined when unknown. */
  priceBasis?: PriceBasis;
  imageUrl?: string;
  distanceMeters?: number;
  rating?: number;
  reviewCount?: number;
  cuisineTags: string[];
  dietaryFlags: string[];
  sectionTags: string[];
  /** The dish's food type and group as labelled (e.g. "Cakes & Tarts", "Bakery & Desserts"). */
  foodType?: string;
  foodCategory?: string;
  isOpen?: boolean;
  verificationStatus: CatalogVerificationStatus;
  menuRightsStatus: string;
  mediaRightsStatus: string;
  menuSourceUrl?: string;
  mediaSourceUrl?: string;
  updatedAt?: string;
  tasteVector?: TasteVector;
  tasteConfidence?: number;
  tasteSource?: string;
}

export interface CatalogRawVenueCard {
  id: string;
  buildingId: string;
  name: string;
  buildingName?: string;
  buildingType?: string;
  unitNumber?: string;
  floor?: string;
  imageUrl?: string;
  latitude?: number;
  longitude?: number;
  distanceMeters?: number;
  isOpen?: boolean;
  menuCount: number;
  /** The stall's best displayable dish: its rating and review count (quality_rating columns). */
  qualityRating?: number;
  qualityReviewCount?: number;
  /** The stall's own logo, when it has one. */
  logoUrl?: string;
  /** Median price of the stall's mains (drinks and sides left out), for "Mains from S$x". */
  mainPrice?: number;
  representativeDish?: Pick<
    CatalogRawDishCard,
    "id" | "name" | "imageUrl" | "price" | "verificationStatus"
  >;
  /** The stall's best dish for the typed query; only on stall search results. */
  matchedDish?: Pick<
    CatalogRawDishCard,
    "id" | "name" | "imageUrl" | "price" | "verificationStatus"
  >;
  verificationStatus: CatalogVerificationStatus;
  menuRightsStatus: string;
  mediaRightsStatus: string;
  menuSourceUrl?: string;
  mediaSourceUrl?: string;
  updatedAt?: string;
  tasteVector?: TasteVector;
  tasteConfidence?: number;
  tasteSource?: string;
}

export interface CatalogRawDishDetail extends CatalogRawDishCard {
  media: CatalogRawMedia[];
}

export interface CatalogRawVenueDetail extends CatalogRawVenueCard {
  address?: string;
  postalCode?: string;
  operatingHours?: string;
}

export type CatalogMapItem =
  | {
      kind: "cluster";
      id: string;
      latitude: number;
      longitude: number;
      count: number;
    }
  | {
      kind: "venue";
      id: string;
      label: string;
      latitude: number;
      longitude: number;
      verificationStatus: CatalogVerificationStatus;
      buildingType?: string;
    };

export interface CatalogMapRequest {
  minLatitude: number;
  minLongitude: number;
  maxLatitude: number;
  maxLongitude: number;
  zoom: number;
  releaseId?: string;
  coordinate?: CatalogCoordinate;
  radiusMeters?: number;
  buildingTypes?: string[];
  cuisineTags?: string[];
  openOnly?: boolean;
  minRating?: number;
  /** Keeps only pins for stalls matching this text (name, building, dish or food type). */
  query?: string;
}

export type CatalogSuggestionKind = "food_type" | "place" | "stall";

/** A Search home suggestion: a food type, a place (hawker centre or mall) or a stall name. */
export interface CatalogSuggestion {
  kind: CatalogSuggestionKind;
  label: string;
  /** Building id, on place suggestions. */
  placeId?: string;
  /** Venue id, on a stall suggestion whose name belongs to one stall; a chain's name has none. */
  venueId?: string;
  /** The stall's building, shown under a stall suggestion that has a venue id. */
  subtitle?: string;
}

/** A mall, hawker centre, food court or other building with several stalls. */
export interface CatalogPlace {
  id: string;
  name: string;
  buildingType?: string;
  /** Stalls in the building. */
  venueCount: number;
  latitude?: number;
  longitude?: number;
  /** From the viewer to the nearest stall in the building, when the request had a position. */
  distanceMeters?: number;
}

export interface CatalogPlacesRequest {
  /** Matches the start of the building name or of any word in it. */
  query?: string;
  coordinate?: CatalogCoordinate;
  /** With a coordinate, keeps only places with a stall inside this radius. */
  radiusMeters?: number;
  limit?: number;
  releaseId?: string;
}

/** A building needs this many stalls to count as a place (also enforced by the RPCs). */
export const CATALOG_PLACE_MIN_STALLS = 3;
/**
 * Inside a place when a stall of it is within this many metres of the phone. A big mall is
 * wider than 200 m and indoor GPS drifts, so 100 m missed people standing inside it.
 */
export const CATALOG_PLACE_ENTER_RADIUS_METERS = 150;

/** Suggestions need at least this many characters; shorter text gets popular food types. */
export const CATALOG_SUGGEST_MIN_CHARS = 2;
export const CATALOG_SUGGEST_LIMIT = 8;

/** catalog_first_letter_search answers one or two typed letters; from three the full searches do. */
export const CATALOG_FIRST_LETTER_MAX_CHARS = 2;
/** The server's caps (20261218100000_first_letter_search.sql). */
export const CATALOG_FIRST_LETTER_DISH_LIMIT = 24;
export const CATALOG_FIRST_LETTER_STALL_LIMIT = 10;

export interface CatalogFirstLetterRequest {
  /** One or two typed letters. */
  prefix: string;
  /**
   * The diner's trusted palate (sweet, spicy, sour, salty, rich, aromatic; 0-10). The server uses
   * it only for a signed-in diner; without it the answer is what is popular.
   */
  tasteVector?: readonly number[];
  /** The diner's dietary needs; dishes that do not meet them are left out. */
  dietaryFlags?: readonly string[];
  coordinate?: CatalogCoordinate;
  dishLimit?: number;
  stallLimit?: number;
}

export interface CatalogFirstLetterAnswer {
  releaseId: string;
  prefix: string;
  /** "taste": ranked by the palate sent; "popular": the catalogue's popular order. */
  basis: "taste" | "popular";
  /** Meals first, one dish per stall; a few treats at the end (see orderMealsFirst). */
  dishes: CatalogRawDishCard[];
  stalls: CatalogRawVenueCard[];
}

type CacheEntry<T> = { expiresAt: number; value: T };
const PAGE_TTL_MS = 60_000;
const DETAIL_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 40;
/** Place lists (malls, hawker centres) change with a catalogue release, so they keep longer. */
const PLACES_TTL_MS = 10 * 60_000;
/** A list that already loaded this session is shown again if a later read of it fails. */
const STALE_MAX_AGE_MS = 30 * 60_000;
/** The phone stops waiting on a list read after this; the server gives up at 8 s on its own. */
const RPC_TIMEOUT_MS = 15_000;
const pageCache = new Map<string, CacheEntry<unknown>>();
const lastGoodPages = new Map<string, { savedAt: number; value: unknown }>();
const detailCache = new Map<string, CacheEntry<unknown>>();
/** Typeahead answers have their own cache, so typing never pushes a results page out of pageCache. */
const suggestCache = new Map<string, CacheEntry<unknown>>();
/** First-letter answers too: a handful of letters, read again and again while people type. */
const firstLetterCache = new Map<string, CacheEntry<unknown>>();
/**
 * Set once the server says it has no catalog_first_letter_search (a database from before
 * 20261218100000): the app then stops asking and shows no first-letter rows this session.
 */
let firstLetterUnsupported = false;

export class CatalogAccessError extends Error {
  readonly kind: CatalogErrorKind;
  readonly fallbackEligible: boolean;

  constructor(
    message: string,
    options: {
      kind?: CatalogErrorKind;
      fallbackEligible?: boolean;
      cause?: unknown;
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "CatalogAccessError";
    this.kind = options.kind ?? "unavailable";
    this.fallbackEligible = options.fallbackEligible ?? false;
  }
}

export class CatalogAuthenticationRequiredError extends CatalogAccessError {
  constructor(message = "Sign in to browse Hungry.", cause?: unknown) {
    super(message, { kind: "authentication_required", fallbackEligible: false, cause });
    this.name = "CatalogAuthenticationRequiredError";
  }
}

export class CatalogSessionInvalidError extends CatalogAccessError {
  constructor(message = "Your session is no longer valid. Sign in again.", cause?: unknown) {
    super(message, { kind: "session_invalid", fallbackEligible: false, cause });
    this.name = "CatalogSessionInvalidError";
  }
}

/**
 * A valid signed-in user is not permitted to read this catalog resource. This
 * is deliberately distinct from an expired session: RLS must not silently
 * sign the user out or make the bundled catalog appear to be an authorised
 * substitute for Supabase.
 */
export class CatalogAuthorizationError extends CatalogAccessError {
  constructor(message = "You are not authorised to access this catalog.", cause?: unknown) {
    super(message, { kind: "authorization", fallbackEligible: false, cause });
    this.name = "CatalogAuthorizationError";
  }
}

export class CatalogConfigurationError extends CatalogAccessError {
  constructor(
    message = "Hungry's account service is not configured for this build.",
    cause?: unknown,
  ) {
    super(message, { kind: "configuration", fallbackEligible: false, cause });
    this.name = "CatalogConfigurationError";
  }
}

/** A malformed request or response is a release defect, never an outage. */
export class CatalogContractError extends CatalogAccessError {
  constructor(message = "The catalog response could not be processed.", cause?: unknown) {
    super(message, { kind: "contract", fallbackEligible: false, cause });
    this.name = "CatalogContractError";
  }
}

/**
 * The release a cursor was pinned to has expired (or the cursor belongs to another release).
 * The list must start again from page 1 on the active release; retrying the cursor never works.
 */
export class CatalogReleaseExpiredError extends CatalogAccessError {
  constructor(message = "The catalog was updated. Reloading the latest results.", cause?: unknown) {
    super(message, { kind: "release_expired", fallbackEligible: false, cause });
    this.name = "CatalogReleaseExpiredError";
  }
}

/**
 * The request limiter answered 429: the caller is searching faster than the endpoint allows.
 * Retrying straight away fails again, and it is not a connection problem, so it has its own copy.
 */
export class CatalogRateLimitedError extends CatalogAccessError {
  constructor(message = "Too many searches in a minute. Try again in a moment.", cause?: unknown) {
    super(message, { kind: "rate_limited", fallbackEligible: false, cause });
    this.name = "CatalogRateLimitedError";
  }
}

export class CatalogNetworkError extends CatalogAccessError {
  constructor(message = "The online catalog could not be reached.", cause?: unknown) {
    super(message, { kind: "network", fallbackEligible: true, cause });
    this.name = "CatalogNetworkError";
  }
}

export class CatalogRpcError extends CatalogAccessError {
  constructor(message = "The online catalog request failed.", cause?: unknown) {
    // Only classified transient failures can reach Excel. An opaque RPC error
    // might be a contract, permissions, or application defect.
    super(message, { kind: "rpc", fallbackEligible: false, cause });
    this.name = "CatalogRpcError";
  }
}

export class CatalogUnavailableError extends CatalogAccessError {
  constructor(message = "The online catalog is temporarily unavailable.", cause?: unknown) {
    super(message, { kind: "unavailable", fallbackEligible: true, cause });
    this.name = "CatalogUnavailableError";
  }
}

export function isCatalogFallbackEligibleError(error: unknown): boolean {
  return error instanceof CatalogAccessError && error.fallbackEligible;
}

export function isCatalogAuthenticationError(error: unknown): boolean {
  return (
    error instanceof CatalogAuthenticationRequiredError ||
    error instanceof CatalogSessionInvalidError
  );
}

function errorRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function errorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  const row = errorRecord(value);
  return typeof row.message === "string" ? row.message : String(value ?? "");
}

function errorStatus(value: unknown): number | undefined {
  const status = Number(errorRecord(value).status);
  return Number.isInteger(status) ? status : undefined;
}

function errorCode(value: unknown): string {
  return String(errorRecord(value).code ?? "").toLowerCase();
}

function looksLikeNetworkFailure(value: unknown): boolean {
  const row = errorRecord(value);
  const message = errorMessage(value).toLowerCase();
  const code = String(row.code ?? "").toLowerCase();
  const status = errorStatus(value);
  return (
    (status !== undefined && status >= 500 && status <= 599) ||
    code === "57014" ||
    ["etimedout", "econnreset", "econnrefused", "enotfound", "eai_again"].includes(code) ||
    errorRecord(value).name === "AbortError" ||
    code.includes("timeout") ||
    message.includes("network request failed") ||
    message.includes("failed to fetch") ||
    message.includes("fetch failed") ||
    message.includes("timed out") ||
    message.includes("timeout") ||
    message.includes("aborted") ||
    message.includes("socket") ||
    message.includes("connection")
  );
}

/** The limiter answers 429 with {"code":"rate_limited"} (app_private.check_request_rate). */
function looksLikeRateLimited(value: unknown): boolean {
  const message = errorMessage(value).toLowerCase();
  return (
    errorStatus(value) === 429 ||
    errorCode(value) === "rate_limited" ||
    message.includes("too many requests")
  );
}

function looksLikeInvalidSession(value: unknown): boolean {
  const status = errorStatus(value);
  const code = errorCode(value);
  const message = errorMessage(value).toLowerCase();
  return (
    status === 401 ||
    code === "pgrst301" ||
    code.includes("jwt") ||
    message.includes("invalid jwt") ||
    message.includes("jwt expired") ||
    message.includes("invalid claim") ||
    message.includes("refresh token") ||
    message.includes("session_not_found")
  );
}

function looksLikeAuthorizationFailure(value: unknown): boolean {
  const status = errorStatus(value);
  const code = errorCode(value);
  const message = errorMessage(value).toLowerCase();
  return (
    status === 403 ||
    code === "42501" ||
    message.includes("row-level security") ||
    message.includes("permission denied") ||
    message.includes("not authorized") ||
    message.includes("not authorised") ||
    message.includes("forbidden")
  );
}

function looksLikeExpiredRelease(value: unknown): boolean {
  const code = errorCode(value);
  const message = errorMessage(value).toLowerCase();
  return (
    code === "22023" ||
    message.includes("catalog release unavailable") ||
    message.includes("catalog cursor release mismatch")
  );
}

function looksLikeConfigurationFailure(value: unknown): boolean {
  const message = errorMessage(value).toLowerCase();
  return message.includes("not configured") || message.includes("missing configuration");
}

function looksLikeContractFailure(value: unknown): boolean {
  const status = errorStatus(value);
  const code = errorCode(value);
  const message = errorMessage(value).toLowerCase();
  return (
    value instanceof SyntaxError ||
    value instanceof TypeError ||
    status === 400 ||
    status === 409 ||
    status === 422 ||
    code.startsWith("pgrst") ||
    code === "22p02" ||
    message.includes("invalid request") ||
    message.includes("failed to parse") ||
    message.includes("parse error") ||
    message.includes("schema cache") ||
    (message.includes("function") && message.includes("does not exist"))
  );
}

/**
 * Classifies only failures with an unambiguous catalog meaning. Opaque errors
 * remain intact so callers cannot turn programming and integration defects
 * into an authenticated Excel fallback.
 */
export function classifyCatalogAccessError(value: unknown, context: "session" | "rpc"): unknown {
  if (value instanceof CatalogAccessError) return value;
  // Called off by the caller: not a failure, so never a "network" error that a fallback covers.
  if (isRequestAbortedError(value)) return value;
  const message = errorMessage(value) || "The online catalog request failed.";
  if (looksLikeConfigurationFailure(value)) return new CatalogConfigurationError(message, value);
  if (looksLikeInvalidSession(value)) return new CatalogSessionInvalidError(message, value);
  if (looksLikeAuthorizationFailure(value)) return new CatalogAuthorizationError(message, value);
  if (looksLikeRateLimited(value)) return new CatalogRateLimitedError(undefined, value);
  if (looksLikeNetworkFailure(value)) return new CatalogNetworkError(message, value);
  if (looksLikeExpiredRelease(value)) return new CatalogReleaseExpiredError(undefined, value);
  if (looksLikeContractFailure(value)) return new CatalogContractError(message, value);

  // getSession may return an unrecognised failure object. Treating that as an
  // invalid session would destroy a valid session; preserve it for diagnostics.
  void context;
  return value;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function verificationStatus(value: unknown): CatalogVerificationStatus {
  return value === "approved" || value === "verified" ? value : "raw";
}

function parseTasteVectorField(value: unknown): TasteVector | undefined {
  if (Array.isArray(value) && value.length === 6) {
    const nums = value.map((v) => Number(v));
    if (nums.every((n) => Number.isFinite(n))) {
      return {
        sweet: nums[0],
        spicy: nums[1],
        sour: nums[2],
        salty: nums[3],
        rich: nums[4],
        aromatic: nums[5],
      };
    }
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const keys = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"] as const;
    if (keys.every((k) => Number.isFinite(Number(rec[k])))) {
      return {
        sweet: Number(rec.sweet),
        spicy: Number(rec.spicy),
        sour: Number(rec.sour),
        salty: Number(rec.salty),
        rich: Number(rec.rich),
        aromatic: Number(rec.aromatic),
      };
    }
  }
  return undefined;
}

async function hydrateDishTasteVectors(cards: CatalogRawDishCard[]): Promise<CatalogRawDishCard[]> {
  if (!isSupabaseConfigured() || cards.length === 0) return cards;
  const missingIds = cards
    .filter((card) => !card.tasteVector && card.id)
    .map((card) => card.id)
    .slice(0, 100);
  if (missingIds.length === 0) return cards;

  try {
    const rows = await callRawRpc("get_dish_taste_vectors_batch", { p_dish_ids: missingIds });
    if (!Array.isArray(rows) || rows.length === 0) return cards;
    const byId = new Map<
      string,
      { tasteVector: TasteVector; tasteConfidence: number; tasteSource?: string }
    >();
    for (const raw of rows) {
      const row = asRecord(raw);
      const id = asString(row.dish_id);
      const vec = parseTasteVectorField(row);
      if (!id || !vec) continue;
      byId.set(id, {
        tasteVector: vec,
        tasteConfidence: asNumber(row.confidence) ?? 0,
        tasteSource: asString(row.source),
      });
    }
    if (byId.size === 0) return cards;
    return cards.map((card) => {
      const hydrated = byId.get(card.id);
      return hydrated ? { ...card, ...hydrated } : card;
    });
  } catch {
    // Non-fatal: older backends without get_dish_taste_vectors_batch continue working cleanly.
    return cards;
  }
}

/** The one vectors read of each page object, kept as long as the page itself is. */
const tasteVectorReads = new WeakMap<object, Promise<CatalogPage<CatalogRawDishCard>>>();

/**
 * The same page with its dishes' taste vectors, or as it was when they cannot be read. Never
 * rejects. A page asks once, however many callers want it.
 */
export function withDishTasteVectors(
  page: CatalogPage<CatalogRawDishCard>,
): Promise<CatalogPage<CatalogRawDishCard>> {
  if (page.releaseId === CATALOG_OFFLINE_RELEASE_ID) return Promise.resolve(page);
  let read = tasteVectorReads.get(page);
  if (!read) {
    read = hydrateDishTasteVectors(page.items).then((items) =>
      items === page.items ? page : { ...page, items },
    );
    tasteVectorReads.set(page, read);
  }
  return read;
}

function mapDishCard(value: unknown, sourceRpc: ServerFilteredCardImageRpc): CatalogRawDishCard {
  const row = asRecord(value);
  const mediaRightsStatus = asString(row.media_rights_status) ?? "unverified";
  return {
    id: asString(row.id) ?? "",
    venueId: asString(row.venue_id) ?? "",
    buildingId: asString(row.building_id) ?? "",
    name: repairCatalogueText(asString(row.name)) ?? "Unnamed dish",
    venueName: repairCatalogueText(asString(row.venue_name)) ?? "Unknown venue",
    buildingName: repairCatalogueText(asString(row.building_name)),
    buildingType: asString(row.building_type),
    description: repairCatalogueText(asString(row.description)),
    price: asNumber(row.price),
    priceRange: asString(row.price_range),
    ...(toPriceBasis(row.price_basis) ? { priceBasis: toPriceBasis(row.price_basis) } : {}),
    imageUrl: sanitizeCatalogCardImageUrl(asString(row.image_url), sourceRpc, {
      rightsStatus: mediaRightsStatus,
      approvedForDisplay: asBoolean(row.media_approved_for_display),
    }),
    distanceMeters: asNumber(row.distance_meters),
    rating: asNumber(row.rating),
    reviewCount: asNumber(row.review_count),
    cuisineTags: asStringArray(row.cuisine_tags),
    dietaryFlags: asStringArray(row.dietary_flags),
    sectionTags: asStringArray(row.section_tags),
    foodType: asString(row.food_type),
    foodCategory: asString(row.food_category),
    isOpen: asBoolean(row.is_open),
    verificationStatus: verificationStatus(row.verification_status),
    menuRightsStatus: asString(row.menu_rights_status) ?? "unverified",
    mediaRightsStatus,
    menuSourceUrl: asString(row.menu_source_url),
    mediaSourceUrl: asString(row.media_source_url),
    updatedAt: asString(row.updated_at),
    ...(parseTasteVectorField(row.taste_vector)
      ? { tasteVector: parseTasteVectorField(row.taste_vector) }
      : {}),
    ...(asNumber(row.taste_confidence) === undefined
      ? {}
      : { tasteConfidence: asNumber(row.taste_confidence) }),
    ...(asString(row.taste_source) ? { tasteSource: asString(row.taste_source) } : {}),
  };
}

function mapVenueCard(value: unknown, sourceRpc: ServerFilteredCardImageRpc): CatalogRawVenueCard {
  const row = asRecord(value);
  const representative = asRecord(row.representative_dish);
  const mediaRightsStatus = asString(row.media_rights_status) ?? "unverified";
  const representativeRightsStatus = asString(representative.media_rights_status) ?? "unverified";
  const matched = asRecord(row.matched_dish);
  return {
    id: asString(row.id) ?? "",
    buildingId: asString(row.building_id) ?? "",
    name: repairCatalogueText(asString(row.name)) ?? "Unnamed venue",
    buildingName: repairCatalogueText(asString(row.building_name)),
    buildingType: asString(row.building_type),
    unitNumber: asString(row.unit_number),
    floor: asString(row.floor),
    imageUrl: sanitizeCatalogCardImageUrl(asString(row.image_url), sourceRpc, {
      rightsStatus: mediaRightsStatus,
      approvedForDisplay: asBoolean(row.media_approved_for_display),
    }),
    latitude: asNumber(row.latitude),
    longitude: asNumber(row.longitude),
    distanceMeters: asNumber(row.distance_meters),
    isOpen: asBoolean(row.is_open),
    menuCount: asNumber(row.menu_count) ?? 0,
    qualityRating: asNumber(row.quality_rating),
    qualityReviewCount: asNumber(row.quality_review_count),
    logoUrl: asString(row.logo_url),
    mainPrice: asNumber(row.main_price),
    matchedDish: asString(matched.id)
      ? {
          id: asString(matched.id) ?? "",
          name: repairCatalogueText(asString(matched.name)) ?? "Unnamed dish",
          imageUrl: sanitizeCatalogCardImageUrl(asString(matched.image_url), sourceRpc, {
            rightsStatus: "unverified",
          }),
          price: asNumber(matched.price),
          verificationStatus: verificationStatus(matched.verification_status),
        }
      : undefined,
    representativeDish: asString(representative.id)
      ? {
          id: asString(representative.id) ?? "",
          name: repairCatalogueText(asString(representative.name)) ?? "Unnamed dish",
          imageUrl: sanitizeCatalogCardImageUrl(asString(representative.image_url), sourceRpc, {
            rightsStatus: representativeRightsStatus,
            approvedForDisplay: asBoolean(representative.media_approved_for_display),
          }),
          price: asNumber(representative.price),
          verificationStatus: verificationStatus(representative.verification_status),
        }
      : undefined,
    verificationStatus: verificationStatus(row.verification_status),
    menuRightsStatus: asString(row.menu_rights_status) ?? "unverified",
    mediaRightsStatus,
    menuSourceUrl: asString(row.menu_source_url),
    mediaSourceUrl: asString(row.media_source_url),
    updatedAt: asString(row.updated_at),
    ...(parseTasteVectorField(row.taste_vector)
      ? { tasteVector: parseTasteVectorField(row.taste_vector) }
      : {}),
    ...(asNumber(row.taste_confidence) === undefined
      ? {}
      : { tasteConfidence: asNumber(row.taste_confidence) }),
    ...(asString(row.taste_source) ? { tasteSource: asString(row.taste_source) } : {}),
  };
}

function mapMedia(value: unknown): CatalogRawMedia {
  const row = asRecord(value);
  const rightsStatus = asString(row.rights_status) ?? "unverified";
  const approvedForDisplay = asBoolean(row.approved_for_display) ?? false;
  return {
    url: sanitizeCatalogMediaUrl(asString(row.url), rightsStatus, approvedForDisplay) ?? "",
    sourceUrl: asString(row.source_url),
    rightsStatus,
    approvedForDisplay,
    sortOrder: asNumber(row.sort_order) ?? 0,
  };
}

function mapSuggestions(value: unknown): CatalogSuggestion[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): CatalogSuggestion[] => {
    const row = asRecord(item);
    const label = asString(row.label);
    const kind = row.kind;
    if (!label || (kind !== "food_type" && kind !== "place" && kind !== "stall")) return [];
    const placeId = kind === "place" ? asString(row.id) : undefined;
    if (placeId) return [{ kind, label, placeId }];
    const venueId = kind === "stall" ? asString(row.id) : undefined;
    if (venueId) return [{ kind, label, venueId, subtitle: asString(row.subtitle) }];
    return [{ kind, label }];
  });
}

function mapPlace(value: unknown): CatalogPlace[] {
  const row = asRecord(value);
  const id = asString(row.id);
  const name = repairCatalogueText(asString(row.name));
  if (!id || !name) return [];
  return [
    {
      id,
      name,
      buildingType: asString(row.building_type),
      venueCount: asNumber(row.venue_count) ?? 0,
      latitude: asNumber(row.latitude),
      longitude: asNumber(row.longitude),
      distanceMeters: asNumber(row.distance_meters),
    },
  ];
}

/**
 * The server's zoomed-out branch (below 14) groups pins into cells with nested aggregates, which
 * Postgres rejects ("aggregate function calls cannot be nested", 42803), so every zoomed-out map
 * read failed. Ask for the venue branch instead: it returns the pins nearest the viewport centre.
 */
export const MAP_VIEWPORT_MIN_SERVER_ZOOM = 14;
export function mapViewportZoom(zoom: number): number {
  return Math.max(zoom, MAP_VIEWPORT_MIN_SERVER_ZOOM);
}

function normaliseRequest(request: CatalogPageRequest): Record<string, unknown> {
  return {
    // Sent only for a place, so every other read keeps working against the older signature.
    ...(request.buildingId ? { p_building_id: request.buildingId } : {}),
    p_query: request.query?.trim().slice(0, CATALOG_QUERY_MAX_CHARS) || null,
    p_lat: request.coordinate?.latitude ?? null,
    p_lng: request.coordinate?.longitude ?? null,
    p_radius_meters: request.radiusMeters ?? null,
    p_cuisine_tags: request.cuisineTags ?? [],
    p_dietary_flags: request.dietaryFlags ?? [],
    p_building_types: request.buildingTypes ?? [],
    p_max_price: request.maxPrice ?? null,
    p_open_only: request.openOnly ?? false,
    p_sort: request.sort ?? "quality",
    p_cursor: request.cursor ?? null,
    p_release_id: request.releaseId ?? null,
    p_limit: Math.max(1, Math.min(request.limit ?? 24, 50)),
  };
}

/** Only the two paged search RPCs take food keywords; sent only when there are some. */
function withFoodKeywords(
  args: Record<string, unknown>,
  request: CatalogPageRequest,
): Record<string, unknown> {
  const keywords = request.foodKeywords?.filter((keyword) => keyword.trim()) ?? [];
  return keywords.length ? { ...args, p_food_keywords: keywords } : args;
}

export function catalogRequestKey(prefix: string, value: Record<string, unknown>): string {
  return `${prefix}:${JSON.stringify(value)}`;
}

function readCache<T>(cache: Map<string, CacheEntry<unknown>>, key: string): T | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function writeCache<T>(
  cache: Map<string, CacheEntry<unknown>>,
  key: string,
  value: T,
  ttl: number,
) {
  cache.delete(key);
  cache.set(key, { value, expiresAt: Date.now() + ttl });
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value as string);
  return value;
}

async function requireAuthenticatedClient() {
  if (!isSupabaseConfigured()) throw new CatalogConfigurationError();
  const client = getSupabaseClient();
  if (!client) throw new CatalogConfigurationError();

  let result;
  try {
    result = await client.auth.getSession();
  } catch (error) {
    throw classifyCatalogAccessError(error, "session");
  }
  if (result.error) throw classifyCatalogAccessError(result.error, "session");
  if (!result.data.session?.user) throw new CatalogAuthenticationRequiredError();
  return client;
}

const PUBLIC_CATALOG_RPCS = new Set([
  "catalog_raw_dishes_page",
  "catalog_raw_venues_page",
  "catalog_raw_venue_menu_page",
  "catalog_raw_dish_detail",
  "catalog_raw_venue_detail",
  "catalog_raw_map_view",
  "catalog_suggest",
  "catalog_first_letter_search",
  "catalog_raw_places",
  "get_launch_zone_places",
]);

async function requireCatalogClient(name: string) {
  if (PUBLIC_CATALOG_RPCS.has(name) && canReadPublicCatalogAsGuest()) {
    const client = getGuestSupabaseClient();
    if (!client) throw new CatalogConfigurationError();
    return client;
  }
  return requireAuthenticatedClient();
}

/** Options a caller can pass to a list read. */
export interface CatalogReadOptions {
  /**
   * Calls the read off (typeahead text typed past). The read rejects with RequestAbortedError,
   * which is never reported, cached or covered by a fallback. A read another caller without a
   * signal shares (the results page) keeps going for that caller.
   */
  signal?: AbortSignal;
  /**
   * listDishes only: "later" returns the page without waiting for its dishes' taste vectors (a
   * second request), for callers that do not rank by them. withDishTasteVectors adds them.
   */
  tasteVectors?: "later";
}

async function callRawRpc<T>(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  throwIfRequestAborted(signal);
  const client = await requireCatalogClient(name);
  throwIfRequestAborted(signal);
  if (signal) return callCancellableRawRpc<T>(client, name, args, signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new CatalogNetworkError("The online catalog took too long to answer.")),
        RPC_TIMEOUT_MS,
      );
    });
    const { data, error } = await Promise.race([client.rpc(name, args), timeout]);
    if (error) throw classifyCatalogAccessError(error, "rpc");
    return data as T;
  } catch (error) {
    throw classifyCatalogAccessError(error, "rpc");
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type CatalogClient = Awaited<ReturnType<typeof requireCatalogClient>>;

/**
 * A catalogue read the caller can call off. supabase-js sends a request that carries a signal
 * straight to fetch, past the app's read policy (createPolicyFetch), so this keeps that policy
 * itself: READ_TIMEOUT_MS per try, and one more try only after a dropped connection or a gateway
 * hiccup (isRetryableReadFailure), never after a timeout. The caller's signal ends the request on
 * the wire as well as the wait.
 */
async function callCancellableRawRpc<T>(
  client: CatalogClient,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const controller = new AbortController();
    let onAbort: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const cancelled = new Promise<never>((_resolve, reject) => {
        onAbort = () => {
          controller.abort();
          reject(new RequestAbortedError());
        };
        signal.addEventListener("abort", onAbort);
      });
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new CatalogNetworkError("The online catalog took too long to answer."));
          controller.abort();
        }, READ_TIMEOUT_MS);
      });
      // n-plus-one-ok: retry loop for single catalog RPC
      const request = client.rpc(name, args);
      const sent =
        typeof request.abortSignal === "function"
          ? request.abortSignal(controller.signal)
          : request;
      const { data, error, status } = await Promise.race([sent, cancelled, timeout]);
      throwIfRequestAborted(signal);
      if (!error) return data as T;
      if (attempt < 2 && isRetryableReadFailure({ ...error, status: status || undefined })) {
        await new Promise((resolve) => setTimeout(resolve, 200));
        throwIfRequestAborted(signal);
        continue;
      }
      throw classifyCatalogAccessError(error, "rpc");
    } catch (error) {
      if (signal.aborted) throw new RequestAbortedError();
      throw classifyCatalogAccessError(error, "rpc");
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  }
}

/**
 * Reads a first-page list through the 60 s cache. Identical reads that overlap share one request,
 * and when the live read fails (the server cancels slow reads, or the phone is offline) the last
 * copy of the same list from this session is shown instead of an error. Later pages (a cursor)
 * and rate-limit, sign-in and release errors are never covered this way.
 */
async function readPage<T>(
  key: string,
  ttl: number,
  cursor: string | null | undefined,
  load: (signal: AbortSignal | undefined) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const cached = readCache<T>(pageCache, key);
  if (cached) return cached;
  try {
    // A read called off leaves the share, the cache and the saved copy as they were.
    const value = await shareAbortableInFlight(getSupabaseClient(), key, load, signal);
    if (!cursor) {
      lastGoodPages.delete(key);
      lastGoodPages.set(key, { savedAt: Date.now(), value });
      while (lastGoodPages.size > MAX_CACHE_ENTRIES) {
        lastGoodPages.delete(lastGoodPages.keys().next().value as string);
      }
    }
    return writeCache(pageCache, key, value, ttl);
  } catch (error) {
    if (isRequestAbortedError(error)) throw error;
    const stale = cursor ? undefined : lastGoodPages.get(key);
    const covers =
      error instanceof CatalogAccessError && (error.kind === "network" || error.kind === "rpc");
    if (stale && covers && Date.now() - stale.savedAt <= STALE_MAX_AGE_MS) {
      return writeCache(pageCache, key, stale.value as T, 10_000);
    }
    throw error;
  }
}

function mapPage<T>(value: unknown, mapItem: (item: unknown) => T): CatalogPage<T> {
  const row = asRecord(value);
  const totals = asRecord(row.totals);
  return {
    items: Array.isArray(row.items) ? row.items.map(mapItem) : [],
    nextCursor: asString(row.next_cursor),
    releaseId: asString(row.release_id) ?? "",
    matchCount: asNumber(row.match_count),
    halalUnconfirmedCount: asNumber(row.halal_unconfirmed_count),
    totals: {
      venues: asNumber(totals.venues) ?? 0,
      dishes: asNumber(totals.dishes) ?? 0,
    },
  };
}

/**
 * The server has no such function: PostgREST's "not in the schema cache" (PGRST202, HTTP 404) or
 * Postgres's "function does not exist" (42883). Anything else is a real failure.
 */
export function isMissingCatalogRpcError(error: unknown): boolean {
  for (let value: unknown = error, depth = 0; value && depth < 4; depth += 1) {
    const record = errorRecord(value);
    const code = String(record.code ?? "").toUpperCase();
    const message = errorMessage(value).toLowerCase();
    if (code === "PGRST202" || code === "42883") return true;
    if (message.includes("could not find the function")) return true;
    if (message.includes("function") && message.includes("does not exist")) return true;
    value = (value as { cause?: unknown }).cause;
  }
  return false;
}

function firstLetterArgs(request: CatalogFirstLetterRequest): Record<string, unknown> {
  const vector = request.tasteVector;
  const usableVector =
    vector && vector.length === 6 && vector.every((value) => Number.isFinite(value))
      ? vector.map((value) => Math.round(Math.max(0, Math.min(10, value)) * 10) / 10)
      : null;
  return {
    p_prefix: request.prefix.trim().toLowerCase().slice(0, CATALOG_FIRST_LETTER_MAX_CHARS),
    p_user_vector: usableVector,
    p_dietary_flags: [...new Set(request.dietaryFlags ?? [])].sort(),
    p_lat: request.coordinate?.latitude ?? null,
    p_lng: request.coordinate?.longitude ?? null,
    p_dish_limit: Math.max(1, Math.min(request.dishLimit ?? CATALOG_FIRST_LETTER_DISH_LIMIT, 40)),
    p_stall_limit: Math.max(
      0,
      Math.min(request.stallLimit ?? CATALOG_FIRST_LETTER_STALL_LIMIT, 10),
    ),
  };
}

function mapFirstLetterAnswer(value: unknown): CatalogFirstLetterAnswer {
  const row = asRecord(value);
  return {
    releaseId: asString(row.release_id) ?? "",
    prefix: asString(row.prefix) ?? "",
    basis: row.basis === "taste" ? "taste" : "popular",
    dishes: Array.isArray(row.dishes)
      ? row.dishes.map((item) => mapDishCard(item, "catalog_first_letter_search"))
      : [],
    stalls: Array.isArray(row.stalls)
      ? row.stalls.map((item) => mapVenueCard(item, "catalog_first_letter_search"))
      : [],
  };
}

export const catalogRawService = {
  clearCache() {
    pageCache.clear();
    detailCache.clear();
    suggestCache.clear();
    firstLetterCache.clear();
    firstLetterUnsupported = false;
    lastGoodPages.clear();
  },

  /**
   * Search answers for one or two typed letters (catalog_first_letter_search): dishes and stalls
   * whose name starts with them, ranked by the palate sent or by popularity, meals first. Kept a
   * minute per request, and identical reads share one request. Null when the server is older than
   * the function, so the caller shows no first-letter rows; other failures are thrown.
   */
  async listFirstLetter(
    request: CatalogFirstLetterRequest,
    options: CatalogReadOptions = {},
  ): Promise<CatalogFirstLetterAnswer | null> {
    const args = firstLetterArgs(request);
    const prefix = String(args.p_prefix);
    if (!prefix || firstLetterUnsupported) return null;
    const key = catalogRequestKey("first-letter", args);
    const cached = readCache<CatalogFirstLetterAnswer>(firstLetterCache, key);
    if (cached) return cached;
    try {
      const answer = await shareAbortableInFlight(
        getSupabaseClient(),
        key,
        async (signal) =>
          mapFirstLetterAnswer(await callRawRpc("catalog_first_letter_search", args, signal)),
        options.signal,
      );
      return writeCache(firstLetterCache, key, answer, PAGE_TTL_MS);
    } catch (error) {
      if (isRequestAbortedError(error)) throw error;
      if (isMissingCatalogRpcError(error)) {
        firstLetterUnsupported = true;
        return null;
      }
      throw error;
    }
  },

  /** A first-letter answer already on the phone (no request), for showing it without a wait. */
  peekFirstLetter(request: CatalogFirstLetterRequest): CatalogFirstLetterAnswer | null {
    const args = firstLetterArgs(request);
    if (!args.p_prefix) return null;
    return readCache<CatalogFirstLetterAnswer>(
      firstLetterCache,
      catalogRequestKey("first-letter", args),
    );
  },

  peekDishes(request: CatalogPageRequest): CatalogPage<CatalogRawDishCard> | null {
    const args = withFoodKeywords(normaliseRequest(request), request);
    return readCache<CatalogPage<CatalogRawDishCard>>(pageCache, catalogRequestKey("dishes", args));
  },

  peekVenues(request: CatalogPageRequest): CatalogPage<CatalogRawVenueCard> | null {
    const args = withFoodKeywords(normaliseRequest(request), request);
    return readCache<CatalogPage<CatalogRawVenueCard>>(
      pageCache,
      catalogRequestKey("venues", args),
    );
  },

  async listDishes(
    request: CatalogPageRequest,
    options: CatalogReadOptions = {},
  ): Promise<CatalogPage<CatalogRawDishCard>> {
    const args = withFoodKeywords(normaliseRequest(request), request);
    const key = catalogRequestKey("dishes", args);
    const page = await readPage(
      key,
      PAGE_TTL_MS,
      request.cursor,
      async (signal) =>
        mapPage(await callRawRpc("catalog_raw_dishes_page", args, signal), (item) =>
          mapDishCard(item, "catalog_raw_dishes_page"),
        ),
      options.signal,
    );
    if (options.tasteVectors === "later") return page;
    // Plain nearby browsing is ordered by distance, so it never waits for a second request.
    if (!request.query?.trim() && (request.sort ?? "quality") === "nearby") return page;
    const withVectors = await withDishTasteVectors(page);
    throwIfRequestAborted(options.signal);
    return withVectors;
  },

  async listVenues(
    request: CatalogPageRequest,
    options: CatalogReadOptions = {},
  ): Promise<CatalogPage<CatalogRawVenueCard>> {
    const args = withFoodKeywords(normaliseRequest(request), request);
    const key = catalogRequestKey("venues", args);
    return readPage(
      key,
      PAGE_TTL_MS,
      request.cursor,
      async (signal) =>
        mapPage(await callRawRpc("catalog_raw_venues_page", args, signal), (item) =>
          mapVenueCard(item, "catalog_raw_venues_page"),
        ),
      options.signal,
    );
  },

  /** Typeahead for Search home; under two characters it returns popular food types. */
  async suggest(prefix: string, options: CatalogReadOptions = {}): Promise<CatalogSuggestion[]> {
    const trimmed = prefix.trim().slice(0, 64);
    const args = {
      p_prefix: trimmed.length >= CATALOG_SUGGEST_MIN_CHARS ? trimmed : null,
      p_limit: CATALOG_SUGGEST_LIMIT,
    };
    const key = catalogRequestKey("suggest", { p_prefix: args.p_prefix?.toLowerCase() ?? null });
    const cached = readCache<CatalogSuggestion[]>(suggestCache, key);
    if (cached) return cached;
    // A press-in, a fast typist and the screen can ask for the same text at once: one request.
    return shareAbortableInFlight(
      getSupabaseClient(),
      key,
      async (signal) => {
        const items = mapSuggestions(await callRawRpc("catalog_suggest", args, signal));
        return writeCache(suggestCache, key, items, PAGE_TTL_MS);
      },
      options.signal,
    );
  },

  /** Malls, hawker centres and food courts by name and/or position. */
  async listPlaces(request: CatalogPlacesRequest): Promise<CatalogPlace[]> {
    const args = {
      p_query: request.query?.trim().slice(0, 64) || null,
      p_lat: request.coordinate?.latitude ?? null,
      p_lng: request.coordinate?.longitude ?? null,
      p_radius_meters: request.radiusMeters ?? null,
      p_limit: Math.max(1, Math.min(request.limit ?? 8, 20)),
      p_release_id: request.releaseId ?? null,
    };
    const key = catalogRequestKey("places", args);
    return readPage(key, PLACES_TTL_MS, null, async () => {
      const rows = await callRawRpc<unknown>("catalog_raw_places", args);
      return Array.isArray(rows) ? rows.flatMap(mapPlace) : [];
    });
  },

  /**
   * The launch zone's places in the order Home, Search and the onboarding picks show them
   * (Jurong West Hawker Centre, Pioneer Mall, Kimly Coffeeshop (Blk 651)), with their stall counts. The `id` of each
   * works as `buildingId` on the page reads.
   */
  async listLaunchZonePlaces(): Promise<CatalogPlace[]> {
    // Only an account or an explicit guest session may read a cached response.
    await requireCatalogClient("get_launch_zone_places");
    const key = catalogRequestKey("launch-zone-places", {});
    return readPage(key, PLACES_TTL_MS, null, async () => {
      const rows = await callRawRpc<unknown>("get_launch_zone_places", {});
      return Array.isArray(rows) ? rows.flatMap(mapPlace) : [];
    });
  },

  async getDish(id: string, releaseId?: string): Promise<CatalogRawDishDetail> {
    const key = `dish:${releaseId ?? "active"}:${id}`;
    const cached = readCache<CatalogRawDishDetail>(detailCache, key);
    if (cached) return cached;
    const row = asRecord(
      await callRawRpc("catalog_raw_dish_detail", {
        p_dish_id: id,
        p_release_id: releaseId ?? null,
      }),
    );
    if (!asString(row.id)) throw new CatalogUnavailableError("Dish details are unavailable.");
    const detail: CatalogRawDishDetail = {
      ...mapDishCard(row, "catalog_raw_dish_detail"),
      media: Array.isArray(row.media) ? row.media.map(mapMedia) : [],
    };
    return writeCache(detailCache, key, detail, DETAIL_TTL_MS);
  },

  async getVenue(id: string, releaseId?: string): Promise<CatalogRawVenueDetail> {
    const key = `venue:${releaseId ?? "active"}:${id}`;
    const cached = readCache<CatalogRawVenueDetail>(detailCache, key);
    if (cached) return cached;
    const row = asRecord(
      await callRawRpc("catalog_raw_venue_detail", {
        p_venue_id: id,
        p_release_id: releaseId ?? null,
      }),
    );
    if (!asString(row.id)) throw new CatalogUnavailableError("Stall details are unavailable.");
    const detail: CatalogRawVenueDetail = {
      ...mapVenueCard(row, "catalog_raw_venue_detail"),
      address: asString(row.address),
      postalCode: asString(row.postal_code),
      operatingHours: asString(row.operating_hours),
    };
    return writeCache(detailCache, key, detail, DETAIL_TTL_MS);
  },

  async listVenueMenu(
    venueId: string,
    request: Omit<CatalogPageRequest, "query"> = {},
  ): Promise<CatalogPage<CatalogRawDishCard>> {
    const args = { ...normaliseRequest(request), p_venue_id: venueId };
    const key = catalogRequestKey("venue-menu", args);
    const cached = readCache<CatalogPage<CatalogRawDishCard>>(pageCache, key);
    if (cached) return cached;
    const page = mapPage(await callRawRpc("catalog_raw_venue_menu_page", args), (item) =>
      mapDishCard(item, "catalog_raw_venue_menu_page"),
    );
    return writeCache(pageCache, key, page, PAGE_TTL_MS);
  },

  async getMapViewport(
    request: CatalogMapRequest,
  ): Promise<{ releaseId: string; items: CatalogMapItem[] }> {
    const args = {
      p_min_lat: request.minLatitude,
      p_min_lng: request.minLongitude,
      p_max_lat: request.maxLatitude,
      p_max_lng: request.maxLongitude,
      p_zoom: mapViewportZoom(request.zoom),
      p_release_id: request.releaseId ?? null,
      p_near_lat: request.coordinate?.latitude ?? null,
      p_near_lng: request.coordinate?.longitude ?? null,
      p_radius_meters: request.radiusMeters ?? null,
      p_building_types: request.buildingTypes ?? [],
      p_cuisine_tags: request.cuisineTags ?? [],
      p_open_only: request.openOnly ?? false,
      p_min_rating: request.minRating ?? null,
      // Only sent with a query, so the map still reads while the old signature is live.
      ...(request.query?.trim() ? { p_query: request.query.trim() } : {}),
    };
    const key = catalogRequestKey("map", args);
    const cached = readCache<{ releaseId: string; items: CatalogMapItem[] }>(pageCache, key);
    if (cached) return cached;
    const row = asRecord(await callRawRpc("catalog_raw_map_view", args));
    const items = Array.isArray(row.items)
      ? row.items.flatMap((item): CatalogMapItem[] => {
          const marker = asRecord(item);
          const latitude = asNumber(marker.latitude);
          const longitude = asNumber(marker.longitude);
          if (latitude === undefined || longitude === undefined) return [];
          if (marker.kind === "cluster") {
            return [
              {
                kind: "cluster",
                id: asString(marker.id) ?? "",
                latitude,
                longitude,
                count: asNumber(marker.count) ?? 0,
              },
            ];
          }
          return [
            {
              kind: "venue",
              id: asString(marker.id) ?? "",
              label: asString(marker.label) ?? "Venue",
              latitude,
              longitude,
              verificationStatus: verificationStatus(marker.verification_status),
              buildingType: asString(marker.building_type),
            },
          ];
        })
      : [];
    return writeCache(
      pageCache,
      key,
      { releaseId: asString(row.release_id) ?? "", items },
      PAGE_TTL_MS,
    );
  },
};

export type CatalogRawService = typeof catalogRawService;
