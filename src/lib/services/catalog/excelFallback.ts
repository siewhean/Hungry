import { calculateDistanceMeters } from "@/lib/geo/distance";
import {
  excelRepository,
  getExcelCatalogMetadata,
  getExcelVenueCoordinate,
  listExcelDishes,
  listExcelVenues,
} from "@/lib/services/excel/repositories";
import type {
  CatalogMapItem,
  CatalogMapRequest,
  CatalogPage,
  CatalogPageRequest,
  CatalogRawDishCard,
  CatalogRawDishDetail,
  CatalogRawMedia,
  CatalogRawVenueCard,
  CatalogRawVenueDetail,
  CatalogPlace,
  CatalogPlacesRequest,
  CatalogSuggestion,
} from "@/lib/services/catalog";
import { CATALOG_OFFLINE_RELEASE_ID, CatalogContractError } from "@/lib/services/catalog";
import { sanitizeOfflineCatalogImageUrl } from "@/lib/services/catalog/media";
import type { Coordinate, DietaryFlag, DishDetail } from "@/types/domain";

type ExcelVenue = ReturnType<typeof listExcelVenues>[number];
type CatalogReadService = typeof import("@/lib/services/catalog").catalogRawService;

const FALLBACK_RELEASE_ID = CATALOG_OFFLINE_RELEASE_ID;
const allDishes = listExcelDishes();
const allVenues = listExcelVenues();
const venueById = new Map(allVenues.map((venue) => [venue.id, venue]));
const buildingById = new Map(
  excelRepository.listBuildings().map((building) => [building.id, building]),
);
const dishesByVenueId = new Map<string, DishDetail[]>();

for (const dish of allDishes) {
  const current = dishesByVenueId.get(dish.venueId) ?? [];
  current.push(dish);
  dishesByVenueId.set(dish.venueId, current);
}

function cleanImageUrl(value: string | null | undefined): string | undefined {
  return sanitizeOfflineCatalogImageUrl(value);
}

function dishImageUrl(dish: Pick<DishDetail, "gallery" | "imageUrl">): string | undefined {
  for (const candidate of [...(dish.gallery ?? []), dish.imageUrl]) {
    const url = cleanImageUrl(candidate);
    if (url) return url;
  }
  return undefined;
}

function coordinateForVenue(venueId: string): Coordinate | undefined {
  return getExcelVenueCoordinate(venueId);
}

function distanceForVenue(
  venueId: string,
  coordinate: CatalogPageRequest["coordinate"],
): number | undefined {
  const venueCoordinate = coordinateForVenue(venueId);
  if (!coordinate || !venueCoordinate) return undefined;
  return calculateDistanceMeters(coordinate, venueCoordinate);
}

function normalizedText(values: unknown[]): string {
  return values
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join(" ")
    .trim()
    .toLocaleLowerCase();
}

function dishSearchText(dish: DishDetail, venue: ExcelVenue | undefined): string {
  return normalizedText([
    dish.name,
    dish.description,
    dish.venueName,
    dish.foodTypeTag,
    dish.tasteTags,
    dish.dietaryFlags,
    venue?.name,
    venue?.buildingName,
    venue?.planningArea,
    venue?.address,
    venue?.cuisineTags,
    venue?.dietaryFlags,
  ]);
}

function venueSearchText(venue: ExcelVenue): string {
  return normalizedText([
    venue.name,
    venue.buildingName,
    venue.planningArea,
    venue.address,
    venue.postalCode,
    venue.cuisineTags,
    venue.dietaryFlags,
    (dishesByVenueId.get(venue.id) ?? []).map((dish) => dish.name),
  ]);
}

function matchesAllTags(haystack: string, tags: readonly string[] | undefined): boolean {
  return !tags?.length || tags.every((tag) => haystack.includes(tag.trim().toLocaleLowerCase()));
}

function representativeDish(venue: ExcelVenue): DishDetail | undefined {
  const menu = dishesByVenueId.get(venue.id) ?? [];
  return (
    menu.find((dish) => dish.id === venue.topDishId && Boolean(dishImageUrl(dish))) ??
    menu.find((dish) => Boolean(dishImageUrl(dish))) ??
    menu.find((dish) => dish.id === venue.topDishId) ??
    menu[0]
  );
}

function dishSectionTags(dish: DishDetail, venue: ExcelVenue | undefined): string[] {
  const tags = ["nearby"];
  if (dish.price > 0 && dish.price <= 8) tags.push("budget");
  if (venue?.isOpen) tags.push("late_night");
  if (dish.mustOrder || dish.rating >= 4 || dish.reviewCount >= 25) tags.push("editors_choice");
  return tags;
}

function toDishCard(
  dish: DishDetail,
  coordinate?: CatalogPageRequest["coordinate"],
): CatalogRawDishCard {
  const venue = venueById.get(dish.venueId);
  const building = buildingById.get(dish.buildingId);
  const imageUrl = dishImageUrl(dish);
  return {
    id: dish.id,
    venueId: dish.venueId,
    buildingId: dish.buildingId,
    name: dish.name || "Unnamed dish",
    venueName: dish.venueName || venue?.name || "Unknown venue",
    buildingName: venue?.buildingName ?? building?.name,
    buildingType: building?.type,
    description: dish.description,
    price: Number.isFinite(dish.price) && dish.price > 0 ? dish.price : undefined,
    priceRange: dish.priceRange || undefined,
    imageUrl,
    distanceMeters: distanceForVenue(dish.venueId, coordinate),
    rating: Number.isFinite(dish.rating) && dish.rating > 0 ? dish.rating : undefined,
    reviewCount:
      Number.isFinite(dish.reviewCount) && dish.reviewCount > 0 ? dish.reviewCount : undefined,
    cuisineTags: venue?.cuisineTags ?? [],
    dietaryFlags: dish.dietaryFlags,
    sectionTags: dishSectionTags(dish, venue),
    isOpen: venue?.isOpen,
    verificationStatus: "raw",
    menuRightsStatus: "approved",
    mediaRightsStatus: imageUrl ? "approved" : "unavailable",
  };
}

function toVenueCard(
  venue: ExcelVenue,
  coordinate?: CatalogPageRequest["coordinate"],
): CatalogRawVenueCard {
  const dish = representativeDish(venue);
  const representative = dish ? toDishCard(dish, coordinate) : undefined;
  const venueImage =
    cleanImageUrl(venue.logoUrl) ?? cleanImageUrl(venue.imageUrl) ?? representative?.imageUrl;
  const venueCoordinate = coordinateForVenue(venue.id);
  return {
    id: venue.id,
    buildingId: venue.buildingId,
    name: venue.name || "Unnamed venue",
    buildingName: venue.buildingName ?? buildingById.get(venue.buildingId)?.name,
    buildingType: buildingById.get(venue.buildingId)?.type,
    unitNumber: venue.unitNumber || undefined,
    floor: venue.floor || undefined,
    imageUrl: venueImage,
    latitude: venueCoordinate?.latitude,
    longitude: venueCoordinate?.longitude,
    distanceMeters: distanceForVenue(venue.id, coordinate),
    isOpen: venue.isOpen,
    menuCount: (dishesByVenueId.get(venue.id) ?? []).length,
    representativeDish: representative
      ? {
          id: representative.id,
          name: representative.name,
          imageUrl: representative.imageUrl,
          price: representative.price,
          verificationStatus: representative.verificationStatus,
        }
      : undefined,
    verificationStatus: "raw",
    menuRightsStatus: "approved",
    mediaRightsStatus: venueImage ? "approved" : "unavailable",
  };
}

function queryMatches(value: string, query: string | undefined): boolean {
  const normalized = query?.trim().toLocaleLowerCase();
  return !normalized || value.includes(normalized);
}

/** Noodles / Rice chips: any keyword fragment in the text, like the RPCs' p_food_keywords. */
function matchesAnyKeyword(text: string, keywords: readonly string[] | undefined): boolean {
  const wanted = (keywords ?? [])
    .map((keyword) => keyword.trim().toLocaleLowerCase())
    .filter(Boolean);
  return wanted.length === 0 || wanted.some((keyword) => text.includes(keyword));
}

function filterDishes(request: CatalogPageRequest): CatalogRawDishCard[] {
  return allDishes
    .filter((dish) => {
      if (request.buildingId && dish.buildingId !== request.buildingId) return false;
      const venue = venueById.get(dish.venueId);
      const text = dishSearchText(dish, venue);
      if (!queryMatches(text, request.query)) return false;
      if (!matchesAnyKeyword(normalizedText([dish.name]), request.foodKeywords)) return false;
      if (!matchesAllTags(text, request.cuisineTags)) return false;
      if (
        request.dietaryFlags?.length &&
        !request.dietaryFlags.every((flag) => dish.dietaryFlags.includes(flag as DietaryFlag))
      ) {
        return false;
      }
      if (request.maxPrice !== undefined && dish.price > request.maxPrice) return false;
      if (request.openOnly && venue && !venue.isOpen) return false;
      const buildingType = buildingById.get(dish.buildingId)?.type;
      if (
        request.buildingTypes?.length &&
        !request.buildingTypes.includes(String(buildingType ?? ""))
      ) {
        return false;
      }
      const distance = distanceForVenue(dish.venueId, request.coordinate);
      return !(
        request.coordinate &&
        request.radiusMeters !== undefined &&
        distance !== undefined &&
        distance > request.radiusMeters
      );
    })
    .map((dish) => toDishCard(dish, request.coordinate))
    .sort((left, right) => {
      if (request.sort === "nearby") {
        return (
          (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
            (right.distanceMeters ?? Number.MAX_SAFE_INTEGER) ||
          Number(Boolean(right.imageUrl)) - Number(Boolean(left.imageUrl)) ||
          (right.rating ?? 0) - (left.rating ?? 0)
        );
      }
      if (request.sort === "relevance" && request.query?.trim()) {
        const query = request.query.trim().toLocaleLowerCase();
        return (
          Number(right.name.toLocaleLowerCase() === query) -
            Number(left.name.toLocaleLowerCase() === query) ||
          Number(Boolean(right.imageUrl)) - Number(Boolean(left.imageUrl)) ||
          (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
            (right.distanceMeters ?? Number.MAX_SAFE_INTEGER)
        );
      }
      return (
        Number(Boolean(right.imageUrl)) - Number(Boolean(left.imageUrl)) ||
        (right.rating ?? 0) - (left.rating ?? 0) ||
        (right.reviewCount ?? 0) - (left.reviewCount ?? 0) ||
        (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
          (right.distanceMeters ?? Number.MAX_SAFE_INTEGER)
      );
    });
}

function filterVenues(request: CatalogPageRequest): CatalogRawVenueCard[] {
  const maxPrice = request.maxPrice;

  return allVenues
    .filter((venue) => {
      if (request.buildingId && venue.buildingId !== request.buildingId) return false;
      const text = venueSearchText(venue);
      if (!queryMatches(text, request.query)) return false;
      if (
        request.foodKeywords?.length &&
        !(dishesByVenueId.get(venue.id) ?? []).some((dish) =>
          matchesAnyKeyword(normalizedText([dish.name]), request.foodKeywords),
        )
      ) {
        return false;
      }
      if (!matchesAllTags(text, request.cuisineTags)) return false;
      if (
        request.dietaryFlags?.length &&
        !request.dietaryFlags.every((flag) => text.includes(flag.toLocaleLowerCase()))
      ) {
        return false;
      }
      if (request.openOnly && !venue.isOpen) return false;
      const buildingType = buildingById.get(venue.buildingId)?.type;
      if (
        request.buildingTypes?.length &&
        !request.buildingTypes.includes(String(buildingType ?? ""))
      ) {
        return false;
      }
      const menu = dishesByVenueId.get(venue.id) ?? [];
      if (maxPrice !== undefined && !menu.some((dish) => dish.price <= maxPrice)) {
        return false;
      }
      const distance = distanceForVenue(venue.id, request.coordinate);
      return !(
        request.coordinate &&
        request.radiusMeters !== undefined &&
        distance !== undefined &&
        distance > request.radiusMeters
      );
    })
    .map((venue) => toVenueCard(venue, request.coordinate))
    .sort((left, right) => {
      if (request.sort === "nearby") {
        return (
          (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
            (right.distanceMeters ?? Number.MAX_SAFE_INTEGER) ||
          Number(Boolean(right.imageUrl)) - Number(Boolean(left.imageUrl))
        );
      }
      return (
        Number(Boolean(right.imageUrl)) - Number(Boolean(left.imageUrl)) ||
        (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
          (right.distanceMeters ?? Number.MAX_SAFE_INTEGER)
      );
    });
}

function cursorOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  // A live RPC cursor has no meaning here. Treating it as offset 0 would
  // silently restart the list from Excel and duplicate rows the caller holds.
  if (!cursor.startsWith("excel:")) {
    throw new CatalogContractError("An online catalog cursor cannot continue an offline list.");
  }
  const parsed = Number(cursor.slice("excel:".length));
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new CatalogContractError("The offline catalog cursor is invalid.");
  }
  return parsed;
}

function pageFromItems<T>(
  items: T[],
  request: CatalogPageRequest,
  totals: { venues: number; dishes: number },
): CatalogPage<T> {
  const offset = cursorOffset(request.cursor);
  const limit = Math.max(1, Math.min(request.limit ?? 24, 50));
  const pageItems = items.slice(offset, offset + limit);
  const nextOffset = offset + pageItems.length;
  return {
    items: pageItems,
    nextCursor: nextOffset < items.length ? `excel:${nextOffset}` : undefined,
    releaseId: FALLBACK_RELEASE_ID,
    totals,
  };
}

const metadata = getExcelCatalogMetadata();
const fallbackTotals = { venues: metadata.venueCount, dishes: metadata.dishCount };

export const excelCatalogFallbackService = {
  clearCache() {
    // The generated Excel catalog is immutable for the lifetime of the bundle.
  },

  async listDishes(request: CatalogPageRequest) {
    const filtered = filterDishes(request);
    return pageFromItems(filtered, request, { venues: allVenues.length, dishes: filtered.length });
  },

  async listVenues(request: CatalogPageRequest) {
    const filtered = filterVenues(request);
    return pageFromItems(filtered, request, { venues: filtered.length, dishes: allDishes.length });
  },

  async getDish(id: string): Promise<CatalogRawDishDetail> {
    const dish = excelRepository.getDishById(id);
    if (!dish) throw new Error("Dish not found in the bundled Excel catalog.");
    const card = toDishCard(dish);
    const media: CatalogRawMedia[] = [...(dish.gallery ?? []), dish.imageUrl]
      .map(cleanImageUrl)
      .filter((url): url is string => Boolean(url))
      .filter((url, index, urls) => urls.indexOf(url) === index)
      .map((url, index) => ({
        url,
        rightsStatus: "approved",
        approvedForDisplay: true,
        sortOrder: index,
      }));
    return { ...card, media };
  },

  async getVenue(id: string): Promise<CatalogRawVenueDetail> {
    const venue = venueById.get(id);
    if (!venue) throw new Error("Venue not found in the bundled Excel catalog.");
    return {
      ...toVenueCard(venue),
      address: venue.address,
      postalCode: venue.postalCode,
      operatingHours: venue.operatingHours || undefined,
    };
  },

  async listVenueMenu(
    venueId: string,
    request: Omit<CatalogPageRequest, "query"> = {},
  ): Promise<CatalogPage<CatalogRawDishCard>> {
    const menu = (dishesByVenueId.get(venueId) ?? []).map((dish) =>
      toDishCard(dish, request.coordinate),
    );
    return pageFromItems(menu, request, fallbackTotals);
  },

  async getMapViewport(
    request: CatalogMapRequest,
  ): Promise<{ releaseId: string; items: CatalogMapItem[] }> {
    const items = allVenues.flatMap((venue): CatalogMapItem[] => {
      const coordinate = coordinateForVenue(venue.id);
      if (!coordinate) return [];
      if (
        coordinate.latitude < request.minLatitude ||
        coordinate.latitude > request.maxLatitude ||
        coordinate.longitude < request.minLongitude ||
        coordinate.longitude > request.maxLongitude
      ) {
        return [];
      }
      return [
        {
          kind: "venue",
          id: venue.id,
          label: venue.name,
          latitude: coordinate.latitude,
          longitude: coordinate.longitude,
          verificationStatus: "raw",
        },
      ];
    });
    return { releaseId: FALLBACK_RELEASE_ID, items: items.slice(0, 500) };
  },

  // The offline catalog has no typeahead index; Search home shows no suggestions.
  async suggest(): Promise<CatalogSuggestion[]> {
    return [];
  },

  // Nor a first-letter read: Search shows no first-letter rows offline.
  async listFirstLetter(): Promise<null> {
    return null;
  },

  peekFirstLetter(): null {
    return null;
  },

  peekDishes(): null {
    return null;
  },

  peekVenues(): null {
    return null;
  },

  // Place search (malls, hawker centres) needs the live catalog; offline it finds none.
  async listPlaces(_request: CatalogPlacesRequest): Promise<CatalogPlace[]> {
    return [];
  },

  // The launch zone list lives in the live catalog; offline there is none.
  async listLaunchZonePlaces(): Promise<CatalogPlace[]> {
    return [];
  },
} satisfies CatalogReadService;
