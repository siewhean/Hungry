import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";

/**
 * What a card already knows about a stall, passed as a route param so the stall page can paint its
 * name, photo and place at once. Opening status, halal and dietary claims, ratings and distance
 * stay out on purpose: a card's copy may be old, so they wait for the live answer.
 */
export type StallPrefill = {
  name: string;
  /** The stall's own photo. A dish's would leave when the page fills in, and the page would jump. */
  imageUrl?: string;
  /** The building, or the area when no building is on record. */
  locationName?: string;
};

type PrefillSource = {
  name?: string;
  imageUrl?: string;
  buildingName?: string;
  planningArea?: string;
};

/** A prefill from any stall-shaped object; undefined when it has no name to show. */
export function stallPrefillFrom(source: PrefillSource | undefined): StallPrefill | undefined {
  const name = source?.name?.trim();
  if (!source || !name) return undefined;
  const imageUrl = sanitizeCatalogImageUrl(source.imageUrl);
  const locationName = source.buildingName?.trim() || source.planningArea?.trim();
  return {
    name,
    ...(imageUrl ? { imageUrl } : {}),
    ...(locationName ? { locationName } : {}),
  };
}

/** The route param, when a card in the app set it. A link can only carry text, which is ignored. */
export function readStallPrefill(param: unknown): StallPrefill | undefined {
  return typeof (param as StallPrefill | null | undefined)?.name === "string"
    ? (param as StallPrefill)
    : undefined;
}
