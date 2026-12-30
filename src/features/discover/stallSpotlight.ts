import { getDiscoverCardImage, getDishImageCandidates } from "@/features/discover/bites";
import { resolveVenueDistanceMeters } from "@/features/detail/stallLocation";
import { getBuildingById } from "@/lib/geo/singaporeBuildings";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Coordinate, DietaryFlag, DishDetail, VenueSummary } from "@/types/domain";

export const STALL_SPOTLIGHT_COUNT = 5;
const MIN_STRIP_DISHES = 4; // One distinct hero plus three visible dishes and a fourth to swipe to.
export const STALL_SPOTLIGHT_MAX_DISHES = 12;

export interface StallSpotlightItem {
  id: string;
  venue: VenueSummary;
  heroImageUrl: string | null;
  heroDish: DishDetail;
  isVenueCover?: boolean;
  stripDishes: DishDetail[];
  photoDishCount: number;
  rating?: number;
  reviewCount: number;
  locationLabel: string;
  kickerLabel: string;
}

export function getVerifiedDishPhotoUrl(dish: DishDetail): string | null {
  const raw = getDiscoverCardImage(getDishImageCandidates(dish)).imageUrl;
  const clean = sanitizeCatalogImageUrl(raw);
  return clean && clean.trim().length > 0 ? clean : null;
}

function formatDistanceLabel(distanceMeters?: number): string | null {
  if (
    typeof distanceMeters !== "number" ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters <= 0
  ) {
    return null;
  }
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m`
    : `${(distanceMeters / 1000).toFixed(1)} km`;
}

function buildLocationLabel(
  venue: VenueSummary,
  omitDistance: boolean,
  distanceMeters?: number,
): string {
  const address =
    venue.address?.trim() || venue.buildingName?.trim() || venue.planningArea?.trim() || "";
  const unit = venue.unitNumber?.trim();
  const place =
    unit && !address.toLowerCase().includes(unit.toLowerCase())
      ? [unit, address].filter(Boolean).join(", ")
      : address;
  const distance = omitDistance ? null : formatDistanceLabel(distanceMeters);
  return [place, distance].filter(Boolean).join(" · ");
}

function readDishesForVenue(
  dishesByVenueId:
    | ReadonlyMap<string, readonly DishDetail[]>
    | Record<string, readonly DishDetail[]>,
  venueId: string,
): readonly DishDetail[] {
  if (dishesByVenueId instanceof Map) {
    return dishesByVenueId.get(venueId) ?? [];
  }
  return (dishesByVenueId as Record<string, readonly DishDetail[]>)[venueId] ?? [];
}

// Match common CDN variants without altering the signed URL used to display the photo.
function photoKey(url: string) {
  const [path, query] = url.split("#")[0]!.split("?");
  const identity = query
    ?.split("&")
    .filter(
      (part) =>
        !/^(w|h|width|height|quality|q|fit|format|resize|token|signature|expires|x-amz-[^=]+)=/i.test(
          part,
        ),
    )
    .sort()
    .join("&");
  return identity ? path + "?" + identity : path!;
}

function orderVenuePhotoDishes(dishes: readonly DishDetail[], seenUrls: Set<string>): DishDetail[] {
  const sorted = [...dishes].sort((a, b) => {
    const mustDiff = Number(Boolean(b.mustOrder)) - Number(Boolean(a.mustOrder));
    if (mustDiff !== 0) return mustDiff;
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
  });

  const uniquePhotoDishes: DishDetail[] = [];
  for (const dish of sorted) {
    const photoUrl = getVerifiedDishPhotoUrl(dish);
    if (!photoUrl) continue;
    const key = photoKey(photoUrl);
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    uniquePhotoDishes.push(dish);
  }
  return uniquePhotoDishes;
}

/**
 * Selects the top stalls with the most verified dish photos so Home can showcase
 * an App Store Today-style hero paired with a horizontally scrollable 3-dish row.
 */
export function selectTopPhotoRichStalls(params: {
  venues: readonly VenueSummary[];
  dishesByVenueId:
    | ReadonlyMap<string, readonly DishDetail[]>
    | Record<string, readonly DishDetail[]>;
  dietaryPreferences?: readonly DietaryFlag[];
  limit?: number;
  maxDishesPerStall?: number;
  omitDistance?: boolean;
  userOrigin?: Coordinate;
  buildingCoordinatesById?: ReadonlyMap<string, Coordinate>;
}): StallSpotlightItem[] {
  const {
    venues,
    dishesByVenueId,
    dietaryPreferences = [],
    limit = STALL_SPOTLIGHT_COUNT,
    maxDishesPerStall = STALL_SPOTLIGHT_MAX_DISHES,
    omitDistance = false,
    userOrigin,
    buildingCoordinatesById,
  } = params;

  const uniqueVenues = Array.from(new Map(venues.map((venue) => [venue.id, venue])).values());
  const byBrand = new Map<string, StallSpotlightItem & { resolvedDistanceMeters?: number }>();
  for (const venue of uniqueVenues) {
    const rawDishes = readDishesForVenue(dishesByVenueId, venue.id);
    if (rawDishes.length < MIN_STRIP_DISHES) continue;
    const logo = sanitizeCatalogImageUrl(venue.logoUrl);
    const seenUrls = new Set(logo ? [photoKey(logo)] : []);
    const eligibleDishes = rawDishes.filter(
      (dish) =>
        dish.venueId === venue.id &&
        dietaryPreferences.every((flag) => dish.dietaryFlags?.includes(flag)),
    );
    const photoDishes = orderVenuePhotoDishes(eligibleDishes, seenUrls);
    if (photoDishes.length < MIN_STRIP_DISHES) continue;

    const cover = sanitizeCatalogImageUrl(
      getDiscoverCardImage([{ imageUrl: venue.imageUrl, imageSourceType: "venue" }]).imageUrl,
    );
    // A venue cover can itself be a menu image. Never reintroduce a filtered dish as hero.
    const coverKey = cover && photoKey(cover);
    const isVenueCover =
      !!coverKey &&
      !seenUrls.has(coverKey) &&
      !rawDishes.some((dish) =>
        getDishImageCandidates(dish).some(
          ({ imageUrl }) => imageUrl && photoKey(imageUrl.trim()) === coverKey,
        ),
      );
    const heroDish = photoDishes[0]!;
    const heroImageUrl = isVenueCover ? cover : getVerifiedDishPhotoUrl(heroDish);
    const stripStart = isVenueCover ? 0 : 1;
    const stripDishes = photoDishes.slice(stripStart, stripStart + maxDishesPerStall);
    if (!heroImageUrl || stripDishes.length < MIN_STRIP_DISHES) continue;

    const buildingCoordinate =
      buildingCoordinatesById?.get(venue.buildingId) ??
      getBuildingById(venue.buildingId)?.coordinate;
    const resolvedDistanceMeters = resolveVenueDistanceMeters(
      userOrigin,
      venue,
      buildingCoordinate,
    );

    // Compare branches only after eligibility, so an ineligible outlet cannot hide a valid one.
    const brandKey = venue.name.trim().toLowerCase().replace(/\s+/g, " ");
    const existing = byBrand.get(brandKey);
    if (
      existing &&
      (existing.photoDishCount > photoDishes.length ||
        (existing.photoDishCount === photoDishes.length &&
          (existing.resolvedDistanceMeters ?? Infinity) <= (resolvedDistanceMeters ?? Infinity)))
    )
      continue;

    const { googleRating, googleReviewCount } = venue;
    const hasRating =
      typeof googleRating === "number" &&
      googleRating > 0 &&
      googleRating <= 5 &&
      typeof googleReviewCount === "number" &&
      Number.isSafeInteger(googleReviewCount) &&
      googleReviewCount > 0;
    byBrand.set(brandKey, {
      id: venue.id,
      venue,
      heroImageUrl,
      heroDish,
      isVenueCover,
      stripDishes,
      photoDishCount: photoDishes.length,
      rating: hasRating ? googleRating : undefined,
      reviewCount: hasRating ? googleReviewCount : 0,
      locationLabel: buildLocationLabel(venue, omitDistance, resolvedDistanceMeters),
      resolvedDistanceMeters,
      kickerLabel:
        venue.cuisineTags?.[0]?.trim() ||
        (!isVenueCover && heroDish.foodTypeTag?.trim()) ||
        "Featured stall",
    });
  }

  const candidates = Array.from(byBrand.values());
  candidates.sort((a, b) => {
    const photoDiff = b.photoDishCount - a.photoDishCount;
    if (photoDiff !== 0) return photoDiff;
    const coverDiff = Number(b.isVenueCover) - Number(a.isVenueCover);
    if (coverDiff !== 0) return coverDiff;
    const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
    if (ratingDiff !== 0) return ratingDiff;
    const reviewDiff = b.reviewCount - a.reviewCount;
    if (reviewDiff !== 0) return reviewDiff;
    return (
      (a.resolvedDistanceMeters ?? Number.POSITIVE_INFINITY) -
      (b.resolvedDistanceMeters ?? Number.POSITIVE_INFINITY)
    );
  });

  return candidates.slice(0, limit);
}
