import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import { sanitizeCatalogImageUrl } from "@/lib/services/catalog/media";
import { getSupabaseClient } from "@/lib/services/supabase/client";
import type { DietaryFlag, DishDetail } from "@/types/domain";

type ZoneDish = {
  id: string;
  name: string;
  venue_id: string;
  building_id: string;
  venue_name: string;
  image_url: string;
  price?: number;
  price_range?: string;
  dietary_flags?: DietaryFlag[];
  latitude?: number;
  longitude?: number;
  sweet?: number;
  spicy?: number;
  sour?: number;
  salty?: number;
  rich?: number;
  aromatic?: number;
};

/** The server verifies current catalogue publication and dish photo rights before returning rows. */
export async function getOnboardingZoneDishes(): Promise<DishDetail[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error("The food directory is unavailable.");
  const { data, error } = await client.rpc("get_onboarding_zone_dishes");
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("The food directory did not return onboarding picks.");

  return data.flatMap((row: ZoneDish | null) => {
    if (!row || typeof row.image_url !== "string") return [];
    const imageUrl = sanitizeCatalogImageUrl(row.image_url);
    if (!imageUrl || !row.id || !row.name || !row.venue_id || !row.building_id) return [];
    const { latitude, longitude } = row;
    const venuePin =
      typeof latitude === "number" && typeof longitude === "number"
        ? { latitude, longitude }
        : undefined;
    const tasteVector = { ...NEUTRAL_TASTE_VECTOR };
    for (const key of Object.keys(tasteVector) as (keyof typeof tasteVector)[]) {
      if (typeof row[key] === "number") tasteVector[key] = row[key];
    }
    return [
      {
        id: row.id,
        venueId: row.venue_id,
        buildingId: row.building_id,
        venueName: row.venue_name,
        unitNumber: "",
        floor: "",
        name: row.name,
        imageUrl,
        gallery: [imageUrl],
        distanceMeters: 0,
        rating: 0,
        reviewCount: 0,
        price: row.price ?? 0,
        priceRange: row.price_range ?? "",
        tasteTags: [],
        tasteVector,
        dietaryFlags: row.dietary_flags ?? [],
        venuePin,
        mustOrder: false,
        availabilityFlags: [],
        reviews: [],
      },
    ];
  });
}
