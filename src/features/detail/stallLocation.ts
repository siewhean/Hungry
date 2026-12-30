import { cleanPlaceName } from "@/features/detail/placeNames";
import { getDistanceMetersFromCoordinates } from "@/lib/geo/distance";
import type { Coordinate, DishSummary, VenueSummary } from "@/types/domain";

type BuildingLocation = {
  name?: string;
  address?: string;
  postalCode?: string;
};

export function formatFullStallAddress(
  venue: Pick<VenueSummary, "name" | "unitNumber">,
  building?: BuildingLocation,
) {
  return [
    venue.name,
    venue.unitNumber,
    building?.name,
    building?.address,
    building?.postalCode ? `Singapore ${building.postalCode}` : undefined,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The address as a diner says it: "#01-23, NUS UTown". The stall name is already the page
 * title, and the street and postal code only matter to Google Maps, so they stay out of
 * view. A stall with no building name shows its street instead, still without the postcode.
 */
export function formatShortStallAddress(
  venue: Pick<VenueSummary, "unitNumber">,
  building?: BuildingLocation,
) {
  return [venue.unitNumber?.trim(), cleanPlaceName(building?.name) || building?.address?.trim()]
    .filter(Boolean)
    .join(", ");
}

/**
 * The building a stall card names ("NUS UTown"), so a diner sees where to walk to, written one
 * way for every stall (see cleanPlaceName). Falls back to the planning area ("Queenstown") when
 * the stall has no building on record.
 */
export function stallBuildingLabel(
  venue: Pick<VenueSummary, "buildingName" | "planningArea">,
  building?: { name?: string },
) {
  return (
    cleanPlaceName(venue.buildingName) ||
    cleanPlaceName(building?.name) ||
    venue.planningArea?.trim() ||
    undefined
  );
}

/** Google Maps search by address text, or by "lat,lng" when the stall has its own map pin. */
export function buildMapsSearchUrl(address: string, pin?: Coordinate) {
  const query = pin ? `${pin.latitude},${pin.longitude}` : address;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Google Maps link that opens the stall's listing (hours, photos, reviews) by searching its
 * name with its building and address. A bare "lat,lng" query only drops a pin, so coordinates
 * are used just when the stall has no building or address to search by.
 */
export function buildStallMapsUrl(
  stall: { name: string; buildingName?: string; address?: string; postalCode?: string },
  pin?: Coordinate,
) {
  const hasPlace = Boolean(stall.buildingName || stall.address || stall.postalCode);
  const query = [
    stall.name,
    stall.buildingName,
    stall.address,
    stall.postalCode ? `Singapore ${stall.postalCode}` : undefined,
  ]
    .filter(Boolean)
    .join(", ");
  return buildMapsSearchUrl(query, hasPlace ? undefined : pin);
}

/**
 * The stall's own map pin (a merchant-set pin or stored venue coordinate), when it
 * sits apart from its building's point. Street-level and home-based stalls can be
 * far from the building coordinate; a pin equal to the building adds nothing.
 */
export function getStallPin(
  venue: Pick<VenueSummary, "latitude" | "longitude">,
  buildingCoordinate?: Coordinate,
): Coordinate | undefined {
  if (venue.latitude === undefined || venue.longitude === undefined) return undefined;
  const pin = { latitude: venue.latitude, longitude: venue.longitude };
  if (
    buildingCoordinate &&
    Math.abs(buildingCoordinate.latitude - pin.latitude) < 0.00005 &&
    Math.abs(buildingCoordinate.longitude - pin.longitude) < 0.00005
  ) {
    return undefined;
  }
  return pin;
}

/**
 * Resolves the stall's map coordinate (its own pin when it sits apart from its building, else
 * its building coordinate, else its stored coordinate), skipping invalid (0, 0) placeholders.
 */
export function resolveVenueCoordinate(
  venue: Pick<VenueSummary, "latitude" | "longitude">,
  buildingCoordinate?: Coordinate,
): Coordinate | undefined {
  const validBuilding =
    buildingCoordinate && !(buildingCoordinate.latitude === 0 && buildingCoordinate.longitude === 0)
      ? buildingCoordinate
      : undefined;
  const ownPin = getStallPin(venue, validBuilding);
  if (ownPin && !(ownPin.latitude === 0 && ownPin.longitude === 0)) return ownPin;
  if (validBuilding) return validBuilding;
  if (
    venue.latitude !== undefined &&
    venue.longitude !== undefined &&
    !(venue.latitude === 0 && venue.longitude === 0)
  ) {
    return { latitude: venue.latitude, longitude: venue.longitude };
  }
  return undefined;
}

/**
 * Live distance in meters from `origin` to the stall's resolved coordinate, falling back to the
 * server's `venue.distanceMeters` only when `origin` or stall coordinates are unavailable.
 */
export function resolveVenueDistanceMeters(
  origin: Coordinate | undefined,
  venue: Pick<VenueSummary, "latitude" | "longitude" | "distanceMeters">,
  buildingCoordinate?: Coordinate,
): number | undefined {
  const target = resolveVenueCoordinate(venue, buildingCoordinate);
  const direct = origin && target ? getDistanceMetersFromCoordinates(origin, target) : undefined;
  if (direct !== undefined) return direct;
  if (
    typeof venue.distanceMeters === "number" &&
    Number.isFinite(venue.distanceMeters) &&
    venue.distanceMeters > 0
  ) {
    return Math.round(venue.distanceMeters);
  }
  return undefined;
}

/**
 * "450m away" measured from the user to the stall's building, or undefined when
 * either point is unknown. dishes.distance_meters is a stored column, not the
 * distance from the user, so it is never shown here.
 */
export function formatDistanceFromUser(
  origin: Coordinate | undefined,
  buildingCoordinate: Coordinate | undefined,
) {
  if (!buildingCoordinate) return undefined;
  if (buildingCoordinate.latitude === 0 && buildingCoordinate.longitude === 0) return undefined;
  const meters = getDistanceMetersFromCoordinates(origin, buildingCoordinate);
  if (meters === undefined) return undefined;
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)}km away` : `${meters}m away`;
}

/** Review-weighted average of the stall's dish ratings, or undefined with no reviews. */
export function summarizeStallRating(dishes: Pick<DishSummary, "rating" | "reviewCount">[]) {
  let reviewCount = 0;
  let weightedTotal = 0;
  for (const dish of dishes) {
    if (dish.reviewCount <= 0 || dish.rating <= 0) continue;
    reviewCount += dish.reviewCount;
    weightedTotal += dish.rating * dish.reviewCount;
  }
  if (reviewCount === 0) return undefined;
  return { rating: weightedTotal / reviewCount, reviewCount };
}

/** "S$4.50–S$8.00" from the menu's listed prices, or undefined without prices. */
export function formatStallPriceBand(dishes: Pick<DishSummary, "price">[]) {
  const prices = dishes.map((dish) => dish.price).filter((price) => price > 0);
  if (prices.length === 0) return undefined;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const format = (price: number) => `S$${price.toFixed(2)}`;
  return low === high ? format(low) : `${format(low)}–${format(high)}`;
}
