import type { Coordinate, DietaryFlag, TasteVector } from "@/types/domain";
import { getDistanceMetersFromCoordinates } from "@/lib/geo/distance";
import { DECIDE_STAPLE_KEYWORDS } from "@/features/discovery/decideQuiz";
import { getHungryService } from "@/lib/services/serviceProvider";
import { loadFavouriteStalls } from "./favouriteStalls";
import { loadWheelPrefill } from "./loadPrefill";
import { pickPrefillStalls, WHEEL_PREFILL_COUNT, type WheelPrefillStall } from "./prefill";

/** What the app can put on the wheel with one tap. */
export type WheelFill = "near" | "saved" | "noodles" | "rice" | "desserts";

export const WHEEL_FILLS: readonly { id: WheelFill; label: string }[] = [
  { id: "near", label: "Near you" },
  { id: "saved", label: "Saved" },
  { id: "noodles", label: "Noodles" },
  { id: "rice", label: "Rice" },
  { id: "desserts", label: "Desserts" },
];

/** Words the dish search looks for in names, food types and tags, the quiz's own where it asks. */
const FOOD_KEYWORDS: Partial<Record<WheelFill, string[]>> = {
  noodles: DECIDE_STAPLE_KEYWORDS.noodles,
  rice: DECIDE_STAPLE_KEYWORDS.rice,
  desserts: ["dessert", "cake", "ice cream", "chendol", "cendol", "kacang", "waffle", "tau huay"],
};

/** One batched read of stalls takes 50 ids; the newest saves come first. */
const SAVED_READ_LIMIT = 50;

/** "Saved" is the diner's own list; every other fill needs to know where they are. */
export function fillNeedsLocation(fill: WheelFill): boolean {
  return fill !== "saved";
}

/** The diner's saved stalls and the stalls of their saved dishes, one of each, newest first. */
export async function loadSavedWheelStalls(options: {
  stallIds: readonly string[];
  dishIds: readonly string[];
}) {
  const stallIds = options.stallIds.slice(0, SAVED_READ_LIMIT);
  const [saved, fromDishes] = await Promise.all([
    stallIds.length ? getHungryService().discovery.getVenuesByIds([...stallIds]) : [],
    loadFavouriteStalls(options.dishIds.slice(0, SAVED_READ_LIMIT)),
  ]);
  const photoByVenue = new Map(fromDishes.map(({ venue, hero }) => [venue.id, hero.imageUrl]));
  const venueById = new Map(
    [...saved, ...fromDishes.map(({ venue }) => venue)].map((v) => [v.id, v]),
  );
  const order = [...new Set([...stallIds, ...fromDishes.map(({ venue }) => venue.id)])];
  return order.flatMap((id) => {
    const venue = venueById.get(id);
    return venue ? [{ venue, imageUrl: photoByVenue.get(id) || venue.imageUrl || "" }] : [];
  });
}

/** Stalls for one fill, open ones first and the nearest of them first. Throws when a read fails. */
export async function loadWheelFill(
  fill: WheelFill,
  options: {
    origin: Coordinate | undefined;
    dietaryFlags: DietaryFlag[];
    tasteVector: TasteVector;
    savedStallIds: readonly string[];
    savedDishIds: readonly string[];
    count?: number;
  },
): Promise<WheelPrefillStall[]> {
  const count = options.count ?? WHEEL_PREFILL_COUNT;
  if (fill === "saved") {
    const stalls = await loadSavedWheelStalls({
      stallIds: options.savedStallIds,
      dishIds: options.savedDishIds,
    });
    const candidates = stalls.map(({ venue, imageUrl }, index) => ({
      venueId: venue.id,
      buildingId: venue.buildingId,
      venueName: venue.name,
      imageUrl,
      rating: 0,
      // With no position the newest save leads instead of the nearest stall.
      distanceMeters:
        (options.origin && venue.latitude !== undefined && venue.longitude !== undefined
          ? getDistanceMetersFromCoordinates(options.origin, {
              latitude: venue.latitude,
              longitude: venue.longitude,
            })
          : undefined) ?? Number.MAX_SAFE_INTEGER - stalls.length + index,
    }));
    return pickPrefillStalls(
      candidates,
      new Map(stalls.map(({ venue }) => [venue.id, venue])),
      new Date(),
      count,
    );
  }
  if (!options.origin) return [];
  return loadWheelPrefill({
    origin: options.origin,
    dietaryFlags: options.dietaryFlags,
    tasteVector: options.tasteVector,
    keywords: FOOD_KEYWORDS[fill],
    count,
  });
}

const FOOD_WORD: Partial<Record<WheelFill, string>> = {
  noodles: "noodle ",
  rice: "rice ",
  desserts: "dessert ",
};

const stallWord = (count: number) => (count === 1 ? "stall" : "stalls");

/**
 * The line above the wheel before a spin: "6 open stalls near you", or late at night "1 open stall
 * near you, 3 open soon". With stalls the diner added themselves it only counts them.
 */
export function wheelFillLine(options: {
  fill: WheelFill | null;
  total: number;
  soon: number;
  handAdded: number;
}): string {
  const { fill, total, soon, handAdded } = options;
  if (total === 1) return "Add one more stall to spin";
  if (!fill || handAdded > 0) return `${total} ${stallWord(total)} on the wheel`;
  const open = total - soon;
  const where = fill === "saved" ? "from your saves" : "near you";
  const kind = FOOD_WORD[fill] ?? "";
  if (open === 0) return `${soon} ${kind}${stallWord(soon)} ${where} that open soon`;
  const line = `${open} open ${kind}${stallWord(open)} ${where}`;
  return soon > 0 ? `${line}, ${soon} open soon` : line;
}

/** Why the wheel is empty after a fill found nothing. */
export function emptyFillLine(fill: WheelFill): string {
  if (fill === "saved") return "You have no saved stalls yet. Save a few, or add some here.";
  const kind = FOOD_WORD[fill] ?? "";
  return `No ${kind}stalls near you are open right now. Add a few yourself.`;
}
