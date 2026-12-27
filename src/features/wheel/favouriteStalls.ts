import { getHungryService } from "@/lib/services/serviceProvider";
import type { DishDetail, VenueSummary } from "@/types/domain";

export interface FavouriteStall {
  venue: VenueSummary;
  /** The saved dish the stall is listed for. */
  hero: Pick<DishDetail, "name" | "imageUrl">;
}

/**
 * The stalls behind a diner's saved dishes, one row per stall in the order of the dishes: one
 * batched read for the dishes, one for their stalls. Dishes and stalls that are gone are left out.
 * Throws when a read fails.
 */
export async function loadFavouriteStalls(dishIds: readonly string[]): Promise<FavouriteStall[]> {
  if (dishIds.length === 0) return [];
  const { discovery } = getHungryService();
  const cards = new Map(
    (await discovery.getSavedDishCards([...dishIds])).map((card) => [card.id, card]),
  );
  const heroByVenue = new Map<string, FavouriteStall["hero"]>();
  for (const dishId of dishIds) {
    const card = cards.get(dishId);
    if (!card?.venueId || heroByVenue.has(card.venueId)) continue;
    heroByVenue.set(card.venueId, { name: card.name, imageUrl: card.imageUrl ?? "" });
  }
  if (heroByVenue.size === 0) return [];
  const venues = new Map(
    (await discovery.getVenuesByIds([...heroByVenue.keys()])).map((venue) => [venue.id, venue]),
  );
  return [...heroByVenue].flatMap(([venueId, hero]) => {
    const venue = venues.get(venueId);
    return venue ? [{ venue, hero }] : [];
  });
}
