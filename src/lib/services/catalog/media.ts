import { isRelease01BlockedImageUrl } from "@/constants/release01";

export type CatalogMediaPolicy = {
  approvedForDisplay?: boolean;
  rightsStatus?: string;
};

/**
 * The only image mapping boundary shared by Supabase cards, details, and the
 * authenticated Excel fallback. Invalid, synthetic, or explicitly withheld
 * media becomes absent data so every surface renders its neutral image state.
 */
export function sanitizeCatalogImageUrl(
  value: string | null | undefined,
  policy: CatalogMediaPolicy = {},
): string | undefined {
  const candidate = value?.trim();
  if (!candidate || isRelease01BlockedImageUrl(candidate)) return undefined;
  if (policy.approvedForDisplay === false) return undefined;

  const rightsStatus = policy.rightsStatus?.trim().toLowerCase();
  if (["unavailable", "rejected", "restricted", "removed"].includes(rightsStatus ?? "")) {
    return undefined;
  }

  try {
    const url = new URL(candidate);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

const HUNGRY_R2_IMAGE_HOSTS = new Set([
  "media.usehungry.com",
  "pub-c6bb7333dc094d33ac1c8769124ca867.r2.dev",
  "pub-c1fce340eb504fc7a0d9a52d4b151a01.r2.dev",
]);

/** True when `value` is served from Hungry's Cloudflare R2 media domain or legacy r2.dev hosts. */
export function isHungryR2ImageUrl(value: string | null | undefined): boolean {
  const candidate = value?.trim();
  if (!candidate) return false;
  try {
    const parsed = new URL(candidate);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      HUNGRY_R2_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/** True when `value` points to an AI-generated illustrative asset under R2 `catalog/dish-assets/`. */
export function isHungryAiDishAssetUrl(value: string | null | undefined): boolean {
  if (!isHungryR2ImageUrl(value)) return false;
  try {
    const parsed = new URL(value!.trim());
    return parsed.pathname.toLowerCase().startsWith("/catalog/dish-assets/");
  } catch {
    return false;
  }
}

/**
 * Mirrors `public.catalog_url_is_delivery_app` (20260610120000): Grab, foodpanda and Deliveroo
 * photos are not licensed for display unless the server says so.
 */
export function isDeliveryAppImageUrl(value: string | null | undefined): boolean {
  const url = (value ?? "").toLowerCase();
  return url.includes("grab.com") || url.includes("foodpanda.") || url.includes("deliveroo.");
}

/**
 * The bundled offline (Excel) catalog has no rights data. It keeps first-party photos as before,
 * but never a delivery-app photo, which the server would withhold (no licence on record).
 */
export function sanitizeOfflineCatalogImageUrl(
  value: string | null | undefined,
): string | undefined {
  if (isDeliveryAppImageUrl(value)) return undefined;
  return sanitizeCatalogImageUrl(value, { rightsStatus: "approved", approvedForDisplay: true });
}

export function sanitizeCatalogMediaUrl(
  value: string | null | undefined,
  rightsStatus: string | undefined,
  approvedForDisplay: boolean | undefined,
): string | undefined {
  const normalizedRightsStatus = rightsStatus?.trim().toLowerCase();
  const allowedRightsStatuses = new Set([
    "approved",
    "licensed",
    "owned",
    "permitted",
    "permitted_api",
    "merchant_owned",
    "operator_owned",
    "user_submitted",
    "brand_official",
    "ai_illustrative",
  ]);

  // Raw catalog responses are untrusted by default. A URL is displayable only
  // when the server explicitly returns both a positive display approval and a
  // recognised rights status; missing projection fields must not surface media.
  if (approvedForDisplay !== true || !allowedRightsStatuses.has(normalizedRightsStatus ?? "")) {
    return undefined;
  }

  // AI illustrative assets are permitted only when hosted on Hungry's Cloudflare R2 CDN.
  if (normalizedRightsStatus === "ai_illustrative" && !isHungryR2ImageUrl(value)) {
    return undefined;
  }

  return sanitizeCatalogImageUrl(value, { rightsStatus, approvedForDisplay });
}

/**
 * Raw-catalog RPCs whose card rows carry an `image_url` the server has already passed through
 * `public.catalog_display_image_url` (approved for display, allowed rights status, no Unsplash,
 * no delivery-app photo unless licensed). The card tables have no `media_approved_for_display`
 * column, so these rows never carry a display flag; the BEFORE INSERT triggers from
 * 20261021150100_catalog_raw_card_display_rights.sql rewrite every `catalog_raw_dish_cards.image_url`,
 * `catalog_raw_venue_cards.image_url` and `representative_dish.image_url` on publish:
 *   - catalog_raw_dishes_page / catalog_raw_venues_page: `to_jsonb(visible)` of the card rows
 *   - catalog_raw_venue_menu_page: delegates to catalog_raw_dishes_page
 *   - catalog_raw_dish_detail / catalog_raw_venue_detail: `to_jsonb(c)` of one card row
 *   - catalog_first_letter_search: `to_jsonb` of the dish and stall card rows, like the pages
 * The dish gallery (`media` from catalog_raw_dish_media) is not in this list: those rows do carry
 * `approved_for_display` and keep the strict `sanitizeCatalogMediaUrl` check.
 */
export const SERVER_FILTERED_CARD_IMAGE_RPCS = [
  "catalog_raw_dishes_page",
  "catalog_first_letter_search",
  "catalog_raw_venues_page",
  "catalog_raw_venue_menu_page",
  "catalog_raw_dish_detail",
  "catalog_raw_venue_detail",
] as const;

export type ServerFilteredCardImageRpc = (typeof SERVER_FILTERED_CARD_IMAGE_RPCS)[number];

const SERVER_FILTERED_CARD_IMAGE_RPC_SET: ReadonlySet<string> = new Set(
  SERVER_FILTERED_CARD_IMAGE_RPCS,
);

/**
 * The card image for a raw-catalog row. Rows from a server-filtered RPC keep their image unless it
 * is blocked, malformed or explicitly withheld (an explicit `false` display flag or a withheld
 * rights status still hides it). Rows from any other source must carry a positive display approval
 * and a recognised rights status, as before.
 */
export function sanitizeCatalogCardImageUrl(
  value: string | null | undefined,
  sourceRpc: string,
  policy: CatalogMediaPolicy = {},
): string | undefined {
  if (!SERVER_FILTERED_CARD_IMAGE_RPC_SET.has(sourceRpc)) {
    return sanitizeCatalogMediaUrl(value, policy.rightsStatus, policy.approvedForDisplay);
  }
  return sanitizeCatalogImageUrl(value, policy);
}

/**
 * Rewrites an unsigned `.1600w.jpg` field-kit object URL to its sibling `.480w.jpg` thumbnail
 * variant. Signed URLs (`?token=...`) bind the signature to the exact object path and are left
 * untouched unless an explicit signed thumbnail URL is supplied separately.
 */
export function preferThumbnailVariantUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.search &&
      /\/field-kit\//i.test(parsed.pathname) &&
      parsed.pathname.endsWith(".1600w.jpg")
    ) {
      parsed.pathname = parsed.pathname.replace(/\.1600w\.jpg$/, ".480w.jpg");
      return parsed.toString();
    }
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.search &&
      HUNGRY_R2_IMAGE_HOSTS.has(parsed.hostname.toLowerCase()) &&
      /\/catalog\/dish-assets\//i.test(parsed.pathname) &&
      parsed.pathname.endsWith("/detail.webp")
    ) {
      parsed.pathname = parsed.pathname.replace(/\/detail\.webp$/, "/thumb.webp");
      return parsed.toString();
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

/**
 * Resolves the compact (~480w) thumbnail URL for list, rail, and strip tiles so small surfaces
 * do not download 1600px–2048px originals against the Supabase Free 5 GB/month egress budget:
 *   1. Uses `explicitThumbUrl` (such as `review.photoThumbnails[i]`) when valid.
 *   2. Rewrites unsigned field-kit `.1600w.jpg` object URLs to their sibling `.480w.jpg` variant
 *      (signed URLs carry a path-bound token in `?token=...` and are never rewritten).
 *   3. Falls back to the sanitized `fullUrl`.
 */
export function resolveThumbnailImageUrl(
  fullUrl: string | null | undefined,
  explicitThumbUrl?: string | null,
): string | undefined {
  const cleanThumb = sanitizeCatalogImageUrl(explicitThumbUrl);
  if (cleanThumb) return cleanThumb;

  const cleanFull = sanitizeCatalogImageUrl(fullUrl);
  if (!cleanFull) return undefined;

  return preferThumbnailVariantUrl(cleanFull);
}
