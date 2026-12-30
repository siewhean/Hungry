import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import { toDisplayName } from "@/features/detail/stallDisplayName";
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

type DiscoveryFeedRow = {
  venue_id?: string;
  venue_name?: string;
  building_id?: string;
  distance_meters?: number;
  top_dish_id?: string;
  top_dish_name?: string;
  top_dish_image?: string;
  top_dish_price?: number;
  top_dish_rating?: number;
  top_dish_review_count?: number;
  cuisine_tags?: string[];
};

const JURONG_WEST_CENTER = { latitude: 1.3404, longitude: 103.709 } as const;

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
        venueName: toDisplayName(row.venue_name),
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

/**
 * Fallback for unrestricted profiles when get_onboarding_zone_dishes returns too few unique
 * stalls: pulls nearby discovery dishes (each already has a server-verified display photo).
 */
export async function getDiscoveryFallbackOnboardingDishes(coordinate?: {
  latitude: number;
  longitude: number;
}): Promise<DishDetail[]> {
  const client = getSupabaseClient();
  if (!client) return [];
  const center = coordinate ?? JURONG_WEST_CENTER;
  const { data, error } = await client.rpc("get_discovery_feed_by_location", {
    p_lat: center.latitude,
    p_lng: center.longitude,
    p_radius_meters: 5000,
    p_limit: 40,
  });
  if (error || !Array.isArray(data)) return [];

  return data.flatMap((row: DiscoveryFeedRow | null) => {
    if (!row || !row.top_dish_id || !row.top_dish_name || !row.venue_id || !row.venue_name) {
      return [];
    }
    const imageUrl = sanitizeCatalogImageUrl(row.top_dish_image);
    if (!imageUrl) return [];
    return [
      {
        id: row.top_dish_id,
        venueId: row.venue_id,
        buildingId: row.building_id ?? "",
        venueName: toDisplayName(row.venue_name),
        unitNumber: "",
        floor: "",
        name: row.top_dish_name,
        imageUrl,
        gallery: [imageUrl],
        distanceMeters: typeof row.distance_meters === "number" ? row.distance_meters : 0,
        rating: typeof row.top_dish_rating === "number" ? row.top_dish_rating : 0,
        reviewCount: typeof row.top_dish_review_count === "number" ? row.top_dish_review_count : 0,
        price: typeof row.top_dish_price === "number" ? row.top_dish_price : 0,
        priceRange: "",
        tasteTags: Array.isArray(row.cuisine_tags) ? row.cuisine_tags.slice(0, 2) : [],
        tasteVector: { ...NEUTRAL_TASTE_VECTOR },
        dietaryFlags: [],
        mustOrder: false,
        availabilityFlags: [],
        reviews: [],
      },
    ];
  });
}
