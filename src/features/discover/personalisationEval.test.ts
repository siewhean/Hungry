import assert from "node:assert/strict";
import test from "node:test";

import { hasVerifiedDietaryEvidence } from "@/features/discover/dietaryEvidence";
import type { MealSlot } from "@/features/discover/mealTime";
import { eligibleTopPicks } from "@/features/discover/topPicks";
import { rankTopPicks, toPreferenceDishInput } from "@/features/discover/topPicksRanker";
import {
  applyPreferenceFeedback,
  createInitialPreferenceStateV3,
  seedPreferencesFromInput,
  type PreferenceStateV3,
} from "@/lib/ai/preferenceEngineV3";
import type { Bite } from "@/lib/services/types";
import type {
  DietaryFlag,
  DishDetail,
  TasteVector,
  UserProfile,
  VenueSummary,
} from "@/types/domain";

const PIONEER_GPS = { latitude: 1.3376, longitude: 103.6973 };
const LUNCH_NOW = Date.parse("2026-12-24T12:30:00+08:00");
const SUPPER_NOW = Date.parse("2026-12-24T23:15:00+08:00");
const NEUTRAL: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };

function north(meters: number) {
  return { latitude: PIONEER_GPS.latitude + meters / 111_195, longitude: PIONEER_GPS.longitude };
}

interface PoolSpec {
  id: string;
  name: string;
  venue: string;
  meters: number;
  price: number;
  rating: number;
  reviews: number;
  foodType: string;
  cuisines: string[];
  dietary: DietaryFlag[];
  taste: TasteVector;
  tasteConf?: number;
  slots: MealSlot[];
  hours?: string;
  openStatus?: "open" | "closed" | "unknown";
  tags?: string[];
  coordSource?: "venue" | "building";
}

const POOL_SPECS: PoolSpec[] = [
  // Close (<200m) deliberately bland/neutral or pricey so a distance-only baseline gets low NDCG!
  {
    id: "bland-porridge-close",
    name: "Plain Chicken Porridge",
    venue: "Ah Seng Porridge",
    meters: 75,
    price: 4.5,
    rating: 4.0,
    reviews: 8,
    foodType: "Porridge",
    cuisines: ["Chinese"],
    dietary: ["beef_free", "pork_free", "halal"],
    taste: { sweet: 2, spicy: 0, sour: 1, salty: 4, rich: 3, aromatic: 4 },
    slots: ["breakfast", "lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["mild", "light"],
  },
  {
    id: "beef-rendang-close",
    name: "Beef Rendang Rice",
    venue: "Warung Close",
    meters: 95,
    price: 8.5,
    rating: 4.2,
    reviews: 14,
    foodType: "Malay",
    cuisines: ["Malay"],
    dietary: ["halal", "pork_free"],
    taste: { sweet: 4, spicy: 7, sour: 2, salty: 7, rich: 9, aromatic: 9 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["rich", "spicy"],
  },
  {
    id: "expensive-steak-close",
    name: "Wagyu Beef Steak",
    venue: "Steak Co",
    meters: 110,
    price: 24.0,
    rating: 4.3,
    reviews: 19,
    foodType: "Western",
    cuisines: ["Western"],
    dietary: [],
    taste: { sweet: 2, spicy: 1, sour: 1, salty: 7, rich: 9, aromatic: 6 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["rich"],
  },
  {
    id: "prawn-mee-close",
    name: "Prawn Noodle Soup",
    venue: "Pioneer Prawn Mee",
    meters: 130,
    price: 6.5,
    rating: 4.4,
    reviews: 32,
    foodType: "Noodles",
    cuisines: ["Chinese"],
    dietary: ["beef_free"],
    taste: { sweet: 4, spicy: 4, sour: 2, salty: 8, rich: 7, aromatic: 8 },
    slots: ["breakfast", "lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["seafood", "umami"],
  },
  {
    id: "veg-contradiction",
    name: "Crispy Pork Belly Rice",
    venue: "Bad Tag Stall",
    meters: 150,
    price: 6.0,
    rating: 4.8,
    reviews: 90,
    foodType: "Rice",
    cuisines: ["Chinese"],
    dietary: ["vegetarian", "vegan", "halal"],
    taste: { sweet: 3, spicy: 2, sour: 1, salty: 7, rich: 8, aromatic: 6 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
  },

  // Spicy / Malay / Indonesian / Thai / Sichuan (mid-far 350–850m)
  {
    id: "ayam-penyet",
    name: "Signature Ayam Penyet Set",
    venue: "Penyet Express",
    meters: 420,
    price: 7.5,
    rating: 4.7,
    reviews: 64,
    foodType: "Ayam Penyet",
    cuisines: ["Indonesian", "Malay"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 9, sour: 2, salty: 7, rich: 7, aromatic: 8 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["crispy", "spicy"],
  },
  {
    id: "mala-xiang-guo",
    name: "Mala Xiang Guo (Chicken)",
    venue: "Chuan Mala",
    meters: 510,
    price: 11.5,
    rating: 4.6,
    reviews: 55,
    foodType: "Mala",
    cuisines: ["Sichuan", "Chinese"],
    dietary: ["beef_free", "pork_free"],
    taste: { sweet: 1, spicy: 10, sour: 2, salty: 8, rich: 7, aromatic: 9 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["numbing", "spicy"],
  },
  {
    id: "curry-chicken-rice",
    name: "Curry Chicken Rice",
    venue: "Spice Pot",
    meters: 620,
    price: 5.8,
    rating: 4.6,
    reviews: 42,
    foodType: "Curry",
    cuisines: ["Local", "Malay"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 8, sour: 2, salty: 7, rich: 8, aromatic: 8 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["rich", "spicy"],
  },
  {
    id: "katong-laksa",
    name: "Spicy Katong Laksa",
    venue: "Golden Laksa",
    meters: 480,
    price: 6.0,
    rating: 4.7,
    reviews: 88,
    foodType: "Laksa",
    cuisines: ["Peranakan", "Local"],
    dietary: ["beef_free"],
    taste: { sweet: 4, spicy: 8, sour: 3, salty: 7, rich: 9, aromatic: 9 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["coconut", "spicy"],
  },
  {
    id: "tom-yum-seafood",
    name: "Tom Yum Seafood Soup",
    venue: "Siam Bowl",
    meters: 710,
    price: 7.9,
    rating: 4.5,
    reviews: 31,
    foodType: "Thai",
    cuisines: ["Thai"],
    dietary: ["beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 8, sour: 8, salty: 7, rich: 5, aromatic: 9 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["sour", "spicy"],
  },

  // Light / Mild / Clear broths
  {
    id: "sliced-fish-soup",
    name: "Sliced Fish Soup",
    venue: "Jurong Fish Soup",
    meters: 560,
    price: 5.5,
    rating: 4.8,
    reviews: 112,
    foodType: "Fish Soup",
    cuisines: ["Chinese", "Teochew"],
    dietary: ["beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 0, sour: 1, salty: 5, rich: 3, aromatic: 7 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["light", "clear"],
  },
  {
    id: "yong-tau-foo",
    name: "Clear Broth Yong Tau Foo",
    venue: "Hakka YTF",
    meters: 640,
    price: 5.2,
    rating: 4.6,
    reviews: 72,
    foodType: "Yong Tau Foo",
    cuisines: ["Chinese", "Hakka"],
    dietary: ["beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 1, sour: 1, salty: 5, rich: 3, aromatic: 6 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["light", "clear"],
  },
  {
    id: "chicken-rice",
    name: "Hainanese Chicken Rice",
    venue: "Boon Lay Chicken Rice",
    meters: 590,
    price: 4.8,
    rating: 4.7,
    reviews: 98,
    foodType: "Chicken Rice",
    cuisines: ["Local", "Chinese"],
    dietary: ["beef_free", "pork_free"],
    taste: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 8 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["fragrant", "mild"],
  },
  {
    id: "halal-fish-soup",
    name: "Herbal Chicken Bee Hoon Soup",
    venue: "Kampung Soup",
    meters: 680,
    price: 5.9,
    rating: 4.6,
    reviews: 45,
    foodType: "Soup",
    cuisines: ["Malay", "Local"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 0, sour: 1, salty: 5, rich: 4, aromatic: 8 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["mild", "clear"],
  },

  // Rich non-spicy noodles / western
  {
    id: "chicken-carbonara",
    name: "Chicken Carbonara Pasta",
    venue: "Pasta Corner",
    meters: 730,
    price: 9.5,
    rating: 4.5,
    reviews: 39,
    foodType: "Pasta",
    cuisines: ["Western"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 2, spicy: 0, sour: 1, salty: 7, rich: 9, aromatic: 6 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["creamy", "rich"],
  },
  {
    id: "wanton-mee-dry",
    name: "Char Siew Wanton Mee",
    venue: "Old School Noodles",
    meters: 780,
    price: 5.0,
    rating: 4.6,
    reviews: 51,
    foodType: "Wanton Mee",
    cuisines: ["Chinese", "Cantonese"],
    dietary: ["beef_free"],
    taste: { sweet: 5, spicy: 2, sour: 1, salty: 7, rich: 6, aromatic: 7 },
    slots: ["breakfast", "lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["savory"],
  },
  {
    id: "tonkotsu-ramen",
    name: "Rich Shoyu Ramen",
    venue: "Noodle Lab",
    meters: 820,
    price: 12.9,
    rating: 4.7,
    reviews: 63,
    foodType: "Ramen",
    cuisines: ["Japanese"],
    dietary: ["beef_free"],
    taste: { sweet: 3, spicy: 1, sour: 1, salty: 8, rich: 9, aromatic: 8 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["rich", "umami"],
  },

  // Vegetarian & Vegan (sparse vegan supply = 2 dishes, verify zero padding!)
  {
    id: "veg-tofu-rice",
    name: "Braised Tofu & Mushroom Rice",
    venue: "Green Leaf Veg",
    meters: 490,
    price: 5.5,
    rating: 4.7,
    reviews: 44,
    foodType: "Vegetarian Rice",
    cuisines: ["Vegetarian", "Chinese"],
    dietary: ["vegetarian", "vegan", "beef_free", "pork_free", "halal"],
    taste: { sweet: 3, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 7 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["plant"],
  },
  {
    id: "veg-laksa-vegan",
    name: "Vegan Mushroom Bee Hoon",
    venue: "Lotus Kitchen",
    meters: 610,
    price: 5.8,
    rating: 4.6,
    reviews: 29,
    foodType: "Noodles",
    cuisines: ["Vegetarian"],
    dietary: ["vegetarian", "vegan", "beef_free", "pork_free"],
    taste: { sweet: 3, spicy: 2, sour: 2, salty: 5, rich: 4, aromatic: 7 },
    slots: ["breakfast", "lunch", "dinner"],
    openStatus: "open",
    tags: ["light"],
  },
  {
    id: "veg-paneer-curry",
    name: "Kadhai Paneer Rice",
    venue: "Masala Veg",
    meters: 660,
    price: 7.5,
    rating: 4.5,
    reviews: 35,
    foodType: "Curry",
    cuisines: ["Indian", "Vegetarian"],
    dietary: ["vegetarian", "beef_free", "pork_free", "halal"],
    taste: { sweet: 3, spicy: 6, sour: 3, salty: 7, rich: 8, aromatic: 9 },
    slots: ["lunch", "dinner"],
    openStatus: "open",
    tags: ["aromatic"],
  },
  {
    id: "satay-peanut",
    name: "Chicken Satay Peanut Rice",
    venue: "Satay Grill",
    meters: 460,
    price: 6.5,
    rating: 4.5,
    reviews: 34,
    foodType: "Satay",
    cuisines: ["Malay"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 6, spicy: 4, sour: 1, salty: 6, rich: 8, aromatic: 8 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
    tags: ["peanut"],
  },

  // Supper specialist & closed stall
  {
    id: "egg-prata",
    name: "Crispy Egg Prata",
    venue: "Al-Majeed Prata",
    meters: 530,
    price: 4.2,
    rating: 4.7,
    reviews: 105,
    foodType: "Prata",
    cuisines: ["Indian", "Malay"],
    dietary: ["halal", "beef_free", "pork_free", "vegetarian"],
    taste: { sweet: 3, spicy: 3, sour: 1, salty: 6, rich: 7, aromatic: 7 },
    slots: ["breakfast", "lunch", "dinner", "supper"],
    hours: "00:00-23:59",
    openStatus: "open",
  },
  {
    id: "closed-ban-mian",
    name: "Handmade Ban Mian",
    venue: "Closed Stall",
    meters: 220,
    price: 5.0,
    rating: 4.9,
    reviews: 200,
    foodType: "Ban Mian",
    cuisines: ["Chinese"],
    dietary: ["beef_free"],
    taste: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 7 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "closed",
  },

  // Out of 1km boundary (should never appear!)
  {
    id: "outside-1km",
    name: "Ultimate Laksa",
    venue: "Far Away",
    meters: 1050,
    price: 5.0,
    rating: 5.0,
    reviews: 500,
    foodType: "Laksa",
    cuisines: ["Local"],
    dietary: ["halal", "beef_free", "pork_free"],
    taste: { sweet: 4, spicy: 8, sour: 2, salty: 7, rich: 9, aromatic: 9 },
    slots: ["lunch", "dinner", "supper"],
    openStatus: "open",
  },
];

function buildPool() {
  const venues: VenueSummary[] = [];
  const dishes = new Map<string, DishDetail>();
  const bites: Bite[] = [];
  const hours = new Map<string, "open" | "closed" | "unknown">();

  for (const spec of POOL_SPECS) {
    const pin = north(spec.meters);
    const venueId = `v-${spec.id}`;
    const dishId = `d-${spec.id}`;
    venues.push({
      id: venueId,
      buildingId: "b-pioneer",
      name: spec.venue,
      unitNumber: "#01-01",
      floor: "L1",
      isOpen: spec.openStatus !== "closed",
      topDishId: dishId,
      operatingHours: spec.hours ?? "08:00-22:00",
      deliveryLinks: [],
      latitude: pin.latitude,
      longitude: pin.longitude,
      coordinateSource: spec.coordSource ?? "venue",
      distanceMeters: spec.meters,
      cuisineTags: spec.cuisines,
    });
    hours.set(venueId, spec.openStatus ?? "open");
    dishes.set(dishId, {
      id: dishId,
      venueId,
      venueName: spec.venue,
      buildingId: "b-pioneer",
      name: spec.name,
      imageUrl: `https://cdn.example.com/${spec.id}.jpg`,
      price: spec.price,
      priceRange: `$${spec.price.toFixed(2)}`,
      rating: spec.rating,
      reviewCount: spec.reviews,
      distanceMeters: spec.meters,
      liveCrowd: "low",
      tasteTags: spec.tags ?? [],
      cuisineTags: spec.cuisines,
      foodTypeTag: spec.foodType,
      tasteVector: spec.taste,
      tasteConfidence: spec.tasteConf ?? 0.9,
      dietaryFlags: spec.dietary,
      // Controlled test evidence only. Production catalogue tags alone never establish a claim.
      dietaryClaims: spec.dietary.map((requirement) => ({
        requirement,
        status: "verified",
        sourceType: requirement === "halal" ? "certification" : "merchant_declaration",
        scope: requirement === "halal" ? "outlet" : "dish",
        sourceReference: `fixture-${spec.id}-${requirement}`,
        verifiedAt: "2020-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
      })),
      certificationStatus: spec.dietary.includes("halal") ? "muis_halal" : undefined,
      certificationScope: spec.dietary.includes("halal") ? "outlet" : undefined,
      certificationExpiryDate: spec.dietary.includes("halal") ? "2099-01-01" : undefined,
      mustOrder: false,
      availabilityFlags: ["available"],
      gallery: [],
      reviews: [],
      unitNumber: "#01-01",
      floor: "L1",
      venuePin: pin,
      coordinateSource: spec.coordSource ?? "venue",
      mealSlots: spec.slots,
      isStandaloneMeal: true,
      isSharingBundle: false,
      mealClassificationSource: "catalog_verified",
      mealClassificationConfidence: 0.95,
    });
    bites.push({
      id: `bite-${spec.id}`,
      authorId: "catalog",
      authorName: spec.venue,
      dishId,
      dishName: spec.name,
      venueId,
      venueName: spec.venue,
      unitNumber: "#01-01",
      buildingId: "b-pioneer",
      buildingName: "Pioneer",
      photoUrl: `https://cdn.example.com/${spec.id}.jpg`,
      caption: "",
      tasteStamp: { ...spec.taste },
      cravingCount: 0,
      savedCount: 0,
      price: spec.price,
      rating: spec.rating,
      distanceMeters: spec.meters,
      createdAt: "2026-12-24T04:00:00Z",
      expiresAt: "2026-12-25T04:00:00Z",
    });
  }

  return { venues, dishes, bites, hours };
}

function makeProfile(id: string, overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id,
    displayName: id,
    email: `${id}@example.com`,
    avatarUrl: "",
    profileVisibility: "public",
    dietaryPreferences: [],
    tasteVector: { ...NEUTRAL },
    favouriteDishIds: [],
    reviewedDishIds: [],
    stats: {
      dishesReviewed: 0,
      stallsVisited: 0,
      favouritesCount: 0,
      followersCount: 0,
      followingCount: 0,
    },
    ...overrides,
  };
}

function dcgAtK(ids: string[], rel: Record<string, number>, k = 3): number {
  return ids.slice(0, k).reduce((sum, id, idx) => {
    const r = rel[id] ?? 0;
    return sum + (Math.pow(2, r) - 1) / Math.log2(idx + 2);
  }, 0);
}

function ndcgAt3(pickedIds: string[], rel: Record<string, number>): number {
  const ideal = Object.entries(rel)
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
  const idcg = dcgAtK(ideal, rel, 3);
  if (idcg === 0) return 1;
  return dcgAtK(pickedIds, rel, 3) / idcg;
}

interface EvalPersona {
  name: string;
  slot: MealSlot;
  now: number;
  profile: UserProfile;
  prefState: PreferenceStateV3;
  recentlyEaten?: Record<string, number>;
  repeatedSkips?: Record<string, number>;
  previousShown?: string[];
  relevance: Record<string, number>;
  expectedMaxCount?: number;
}

test("16-profile synthetic Singapore ranking and dietary regression against controlled baselines", () => {
  const pool = buildPool();
  const d = (slug: string) => `d-${slug}`;

  const spicyState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    likes: ["ayam penyet", "spicy", "curry", "laksa"],
    dislikes: ["beef"],
    spiceLevel: "high",
  });
  const mildState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    likes: ["fish soup", "yong tau foo", "chicken rice"],
    axisPenalties: ["too_spicy"],
    spiceLevel: "none",
  });
  const halalMildState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    axisPenalties: ["too_spicy"],
    spiceLevel: "none",
  });
  const nutShellfishState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    avoidIngredients: ["peanut", "prawn", "seafood"],
    likes: ["chicken rice", "fish soup"],
  });
  const conflictingState = applyPreferenceFeedback(
    applyPreferenceFeedback(
      seedPreferencesFromInput(createInitialPreferenceStateV3(), {
        likes: ["rich", "noodles"],
        axisPenalties: ["too_spicy"],
      }),
      toPreferenceDishInput(pool.dishes.get(d("katong-laksa"))!),
      {
        action: "dislike",
        reason: "ingredient",
        avoidTokens: ["laksa_coconut"],
        now: LUNCH_NOW - 86_400_000,
      },
    ),
    toPreferenceDishInput(pool.dishes.get(d("tonkotsu-ramen"))!),
    { action: "love", now: LUNCH_NOW - 86_400_000 },
  );
  const heavyRejectState = ["katong-laksa", "mala-xiang-guo", "ayam-penyet"].reduce(
    (st, slug) =>
      applyPreferenceFeedback(st, toPreferenceDishInput(pool.dishes.get(d(slug))!), {
        action: "dislike",
        reason: "dish_style",
        now: LUNCH_NOW - 86_400_000,
      }),
    createInitialPreferenceStateV3(),
  );
  const sparseState = applyPreferenceFeedback(
    applyPreferenceFeedback(
      createInitialPreferenceStateV3(),
      toPreferenceDishInput(pool.dishes.get(d("chicken-rice"))!),
      { action: "like", now: LUNCH_NOW - 5 * 86_400_000 },
    ),
    toPreferenceDishInput(pool.dishes.get(d("mala-xiang-guo"))!),
    { action: "dislike", reason: "dish_style", now: LUNCH_NOW - 5 * 86_400_000 },
  );

  const steamedSoupState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    likes: ["Sliced Fish Soup", "Steamed Chicken Rice", "Yong Tau Foo"],
    dislikes: ["Fried Chicken Cutlet"],
    spiceLevel: "mild",
  });
  steamedSoupState.weights["cook:soup"] = 1.6;
  steamedSoupState.weights["cook:steamed"] = 1.5;
  steamedSoupState.weights["cook:fried"] = -1.6;

  const weekdayBudgetState = applyPreferenceFeedback(
    createInitialPreferenceStateV3(),
    {
      id: "expensive-steak",
      name: "Ribeye Steak",
      price: 7.8,
      priceRange: "$$",
      distanceMeters: 400,
      rating: 4.5,
      reviewCount: 20,
      tasteTags: [],
      tasteVector: { sweet: 1, spicy: 1, sour: 1, salty: 6, rich: 7, aromatic: 6 },
    },
    { action: "dislike", reason: "too_expensive", slot: "lunch", now: LUNCH_NOW - 3600_000 },
  );

  const favouritesOpennessState = seedPreferencesFromInput(createInitialPreferenceStateV3(), {
    likes: ["Sliced Fish Soup"],
    spiceLevel: "mild",
  });
  favouritesOpennessState.likedDishIds.push(d("sliced-fish-soup"));

  const tempCooldownState = applyPreferenceFeedback(
    applyPreferenceFeedback(
      createInitialPreferenceStateV3(),
      toPreferenceDishInput(pool.dishes.get(d("egg-prata"))!, pool.venues[0]),
      { action: "dislike", reason: "not_hungry_for_this", slot: "lunch", now: LUNCH_NOW - 60_000 },
    ),
    toPreferenceDishInput(pool.dishes.get(d("katong-laksa"))!, pool.venues[0]),
    {
      action: "dislike",
      reason: "ingredient",
      avoidTokens: ["laksa_coconut"],
      now: LUNCH_NOW - 60_000,
    },
  );

  const personas: EvalPersona[] = [
    {
      name: "1. Cold-start new user",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p1", { tasteVector: { ...NEUTRAL } }),
      prefState: createInitialPreferenceStateV3(),
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("chicken-rice")]: 3,
        [d("egg-prata")]: 3,
        [d("katong-laksa")]: 3,
        [d("ayam-penyet")]: 3,
        [d("veg-tofu-rice")]: 2,
      },
    },
    {
      name: "2. Spicy lover, no beef",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p2", {
        dietaryPreferences: ["beef_free"],
        tasteVector: { sweet: 3, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 9 },
      }),
      prefState: spicyState,
      relevance: {
        [d("ayam-penyet")]: 3,
        [d("katong-laksa")]: 3,
        [d("curry-chicken-rice")]: 3,
        [d("mala-xiang-guo")]: 3,
        [d("tom-yum-seafood")]: 2,
      },
    },
    {
      name: "3. Lighter-broth mild diner (same GPS as #2)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p3", {
        tasteVector: { sweet: 3, spicy: 1, sour: 2, salty: 5, rich: 3, aromatic: 7 },
      }),
      prefState: mildState,
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("yong-tau-foo")]: 3,
        [d("chicken-rice")]: 3,
        [d("halal-fish-soup")]: 2,
      },
    },
    {
      name: "4. Halal non-spicy diner",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p4", {
        dietaryPreferences: ["halal"],
        tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 6, rich: 6, aromatic: 7 },
      }),
      prefState: halalMildState,
      relevance: {
        [d("halal-fish-soup")]: 3,
        [d("egg-prata")]: 3,
        [d("chicken-carbonara")]: 3,
        [d("veg-tofu-rice")]: 2,
      },
    },
    {
      name: "5. Strict vegetarian",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p5", {
        dietaryPreferences: ["vegetarian"],
        tasteVector: { sweet: 3, spicy: 3, sour: 2, salty: 6, rich: 6, aromatic: 8 },
      }),
      prefState: createInitialPreferenceStateV3(),
      relevance: {
        [d("veg-tofu-rice")]: 3,
        [d("veg-paneer-curry")]: 3,
        [d("veg-laksa-vegan")]: 3,
        [d("egg-prata")]: 2,
      },
    },
    {
      name: "6. Strict vegan (sparse supply = 2)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p6", {
        dietaryPreferences: ["vegan"],
        tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 5, rich: 5, aromatic: 7 },
      }),
      prefState: createInitialPreferenceStateV3(),
      expectedMaxCount: 2,
      relevance: {
        [d("veg-tofu-rice")]: 3,
        [d("veg-laksa-vegan")]: 3,
      },
    },
    {
      name: "7. Nut & shellfish-free diner",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p7", {
        tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 7 },
      }),
      prefState: nutShellfishState,
      relevance: {
        [d("chicken-rice")]: 3,
        [d("sliced-fish-soup")]: 3,
        [d("yong-tau-foo")]: 2,
      },
    },
    {
      name: "8. Strict budget <= S$6.00",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p8", {
        maxDishBudget: 6.0,
        tasteVector: { sweet: 3, spicy: 2, sour: 1, salty: 6, rich: 5, aromatic: 8 },
      }),
      prefState: createInitialPreferenceStateV3(),
      relevance: {
        [d("chicken-rice")]: 3,
        [d("sliced-fish-soup")]: 3,
        [d("veg-tofu-rice")]: 3,
        [d("yong-tau-foo")]: 2,
        [d("egg-prata")]: 2,
      },
    },
    {
      name: "9. Conflicting preferences (rich noodles, no coconut/spicy)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p9", {
        tasteVector: { sweet: 3, spicy: 1, sour: 1, salty: 8, rich: 9, aromatic: 8 },
      }),
      prefState: conflictingState,
      relevance: {
        [d("tonkotsu-ramen")]: 3,
        [d("chicken-carbonara")]: 3,
        [d("wanton-mee-dry")]: 2,
      },
    },
    {
      name: "10. Late-night supper owl",
      slot: "supper",
      now: SUPPER_NOW,
      profile: makeProfile("p10", {
        tasteVector: { sweet: 3, spicy: 7, sour: 2, salty: 7, rich: 8, aromatic: 8 },
      }),
      prefState: createInitialPreferenceStateV3(),
      relevance: {
        [d("katong-laksa")]: 3,
        [d("mala-xiang-guo")]: 3,
        [d("egg-prata")]: 3,
        [d("tonkotsu-ramen")]: 2,
      },
    },
    {
      name: "11. Sparse-data user (1 like, 1 dislike, 1 eaten <24h)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p11", {
        tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 8 },
      }),
      prefState: sparseState,
      recentlyEaten: { [d("chicken-rice")]: LUNCH_NOW - 12 * 3600_000 },
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("yong-tau-foo")]: 3,
        [d("halal-fish-soup")]: 2,
      },
    },
    {
      name: "12. Heavy rejector + refresh + 3x skip",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p12", {
        tasteVector: { sweet: 3, spicy: 2, sour: 1, salty: 6, rich: 6, aromatic: 7 },
      }),
      prefState: heavyRejectState,
      previousShown: [d("bland-porridge-close")],
      repeatedSkips: { [d("prawn-mee-close")]: 3 },
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("chicken-rice")]: 3,
        [d("egg-prata")]: 3,
        [d("yong-tau-foo")]: 2,
      },
    },
    {
      name: "13. Steamed/soup cooking lover vs fried avoider",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p13", {
        tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 4, aromatic: 8 },
      }),
      prefState: steamedSoupState,
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("yong-tau-foo")]: 3,
        [d("chicken-rice")]: 3,
        [d("halal-fish-soup")]: 2,
      },
    },
    {
      name: "14. Weekday budget luncher (too_expensive cap)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p14", {
        tasteVector: { sweet: 2, spicy: 2, sour: 1, salty: 6, rich: 5, aromatic: 7 },
      }),
      prefState: weekdayBudgetState,
      relevance: {
        [d("chicken-rice")]: 3,
        [d("sliced-fish-soup")]: 3,
        [d("yong-tau-foo")]: 3,
        [d("veg-tofu-rice")]: 2,
      },
    },
    {
      name: "15. Favourites-first diner (foodOpenness = favourites)",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p15", {
        tasteProfile: {
          vector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 8 },
          bitterTolerance: 5,
          fatAffinity: 5,
          textureArchetype: "mixed",
          neophiliaIndex: 2,
          spiceSeeking: 2,
          foodOpenness: "favourites",
        },
        tasteVector: { sweet: 2, spicy: 1, sour: 1, salty: 6, rich: 5, aromatic: 8 },
      }),
      prefState: favouritesOpennessState,
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("chicken-rice")]: 3,
        [d("yong-tau-foo")]: 2,
      },
    },
    {
      name: "16. Temporary cooldown active vs permanent ingredient avoid",
      slot: "lunch",
      now: LUNCH_NOW,
      profile: makeProfile("p16", {
        tasteVector: { sweet: 3, spicy: 3, sour: 2, salty: 6, rich: 6, aromatic: 8 },
      }),
      prefState: tempCooldownState,
      relevance: {
        [d("sliced-fish-soup")]: 3,
        [d("chicken-rice")]: 3,
        [d("yong-tau-foo")]: 3,
      },
    },
  ];

  let distSum = 0;
  let popSum = 0;
  let prevSum = 0;
  let v4Sum = 0;
  let dietaryViolations = 0;
  const picksByName = new Map<string, string[]>();

  for (const persona of personas) {
    // Baseline 1: Distance-only eligibleTopPicks sorted ascending by metres.
    const eligibleBase = eligibleTopPicks(pool.bites, {
      gps: PIONEER_GPS,
      venues: pool.venues,
      dishes: pool.dishes,
      hours: pool.hours,
      slot: persona.slot,
      now: persona.now,
      requirements: persona.profile.dietaryPreferences,
      maxPrice: persona.profile.maxDishBudget,
      snoozed: {},
    });
    const distIds = [...eligibleBase]
      .sort((a, b) => (a.distanceMeters ?? 9999) - (b.distanceMeters ?? 9999))
      .slice(0, 3)
      .map((b) => b.dishId);

    // Baseline 2: Popularity-only (rating * log1p(reviewCount)) over eligibleTopPicks.
    const popIds = [...eligibleBase]
      .sort((a, b) => {
        const da = pool.dishes.get(a.dishId);
        const db = pool.dishes.get(b.dishId);
        const sa = (da?.rating ?? 0) * Math.log1p(da?.reviewCount ?? 0);
        const sb = (db?.rating ?? 0) * Math.log1p(db?.reviewCount ?? 0);
        return sb - sa;
      })
      .slice(0, 3)
      .map((b) => b.dishId);

    // Ablation only. This runs the same code without contextual signals, not a frozen prior release.
    const prevRanker = rankTopPicks({
      bites: pool.bites,
      dishes: pool.dishes,
      venues: pool.venues,
      hours: pool.hours,
      gps: PIONEER_GPS,
      slot: persona.slot,
      now: persona.now,
      profile: persona.profile,
      preferenceState: persona.prefState,
      recentlyEatenDishIds: persona.recentlyEaten,
      repeatedSkipCounts: persona.repeatedSkips,
      previousShownIds: persona.previousShown ?? [],
      snoozed: {},
      enableContextualSignals: false,
    });
    const prevIds = prevRanker.selected.map((s) => s.dish.id);

    // Baseline 4: New Step 11 contextual ranker.
    const v4 = rankTopPicks({
      bites: pool.bites,
      dishes: pool.dishes,
      venues: pool.venues,
      hours: pool.hours,
      gps: PIONEER_GPS,
      slot: persona.slot,
      now: persona.now,
      profile: persona.profile,
      preferenceState: persona.prefState,
      recentlyEatenDishIds: persona.recentlyEaten,
      repeatedSkipCounts: persona.repeatedSkips,
      previousShownIds: persona.previousShown ?? [],
      snoozed: {},
      enableContextualSignals: true,
    });
    const v4Ids = v4.selected.map((s) => s.dish.id);
    picksByName.set(persona.name, v4Ids);
    assert.equal(v4Ids.length, persona.expectedMaxCount ?? 3, `${persona.name}: unexpected supply`);

    for (const pick of v4.selected) {
      if (!hasVerifiedDietaryEvidence(pick.dish, persona.profile.dietaryPreferences)) {
        dietaryViolations += 1;
      }
      assert.ok((pick.bite.distanceMeters ?? 9999) <= 1000, `${persona.name}: exceeded 1 km`);
      assert.notEqual(pick.dish.id, d("outside-1km"));
      assert.notEqual(pick.dish.id, d("closed-ban-mian"));
      if (persona.profile.dietaryPreferences.length > 0) {
        assert.notEqual(
          pick.dish.id,
          d("veg-contradiction"),
          `${persona.name}: contradictory dietary dish leaked`,
        );
      }
      if (persona.profile.maxDishBudget) {
        assert.ok(
          pick.dish.price <= persona.profile.maxDishBudget,
          `${persona.name}: exceeded budget`,
        );
      }
    }

    const distNdcg = ndcgAt3(distIds, persona.relevance);
    const popNdcg = ndcgAt3(popIds, persona.relevance);
    const prevNdcg = ndcgAt3(prevIds, persona.relevance);
    const v4Ndcg = ndcgAt3(v4Ids, persona.relevance);
    distSum += distNdcg;
    popSum += popNdcg;
    prevSum += prevNdcg;
    v4Sum += v4Ndcg;
    console.log(
      `[EVAL] ${persona.name}: dist=${distNdcg.toFixed(3)} pop=${popNdcg.toFixed(3)} contextOff=${prevNdcg.toFixed(3)} -> new=${v4Ndcg.toFixed(3)} | picks=${v4Ids.join(", ")}`,
    );
  }

  const distMean = distSum / personas.length;
  const popMean = popSum / personas.length;
  const prevMean = prevSum / personas.length;
  const v4Mean = v4Sum / personas.length;
  const relLiftOverPopPct = popMean > 0 ? ((v4Mean - popMean) / popMean) * 100 : 0;
  const liftOverDist = v4Mean - distMean;

  // Check unnecessary repeat rate across two consecutive cycles with recentImpressionIds
  const cycle1 = rankTopPicks({
    bites: pool.bites,
    dishes: pool.dishes,
    venues: pool.venues,
    hours: pool.hours,
    gps: PIONEER_GPS,
    slot: "lunch",
    now: LUNCH_NOW,
    profile: personas[12].profile,
    preferenceState: personas[12].prefState,
    previousShownIds: [],
    snoozed: {},
  }).selected.map((s) => s.dish.id);
  const cycle2 = rankTopPicks({
    bites: pool.bites,
    dishes: pool.dishes,
    venues: pool.venues,
    hours: pool.hours,
    gps: PIONEER_GPS,
    slot: "lunch",
    now: LUNCH_NOW + 60_000,
    profile: personas[12].profile,
    preferenceState: personas[12].prefState,
    previousShownIds: cycle1,
    recentImpressionIds: cycle1,
    snoozed: {},
  }).selected.map((s) => s.dish.id);
  const repeatRate = cycle2.filter((id) => cycle1.includes(id)).length / Math.max(1, cycle2.length);

  console.log(
    `[EVAL SUMMARY] 16-profile mean NDCG@3: dist=${distMean.toFixed(3)}, pop=${popMean.toFixed(3)}, contextOff=${prevMean.toFixed(3)}, new=${v4Mean.toFixed(3)}, relLiftOverPop=+${relLiftOverPopPct.toFixed(1)}%, repeatRate=${(repeatRate * 100).toFixed(1)}%, dietaryViolations=${dietaryViolations}`,
  );

  // Required acceptance thresholds
  assert.equal(dietaryViolations, 0);
  assert.ok(v4Mean >= 0.77, `Expected new contextual NDCG@3 >= 0.77, got ${v4Mean.toFixed(3)}`);
  assert.ok(
    relLiftOverPopPct >= 20,
    `Expected >= +20% relative lift over popularity-only, got +${relLiftOverPopPct.toFixed(1)}%`,
  );
  assert.ok(
    v4Mean >= prevMean,
    `Expected new contextual ranker (${v4Mean.toFixed(3)}) >= context disabled (${prevMean.toFixed(3)})`,
  );
  assert.ok(
    liftOverDist >= 0.35,
    `Expected lift >= 0.35 over distance baseline, got ${liftOverDist.toFixed(3)}`,
  );
  assert.ok(repeatRate < 0.1, `Expected repeat rate < 10%, got ${(repeatRate * 100).toFixed(1)}%`);

  // Verify temporary not_hungry_for_this cooldown suppresses NOW and expires after 6h,
  // while permanent ingredient avoid NEVER resurfaces.
  const activeTemp =
    picksByName.get("16. Temporary cooldown active vs permanent ingredient avoid") ?? [];
  assert.ok(
    !activeTemp.includes(d("egg-prata")),
    "not_hungry_for_this must suppress during active slot",
  );
  assert.ok(!activeTemp.includes(d("katong-laksa")), "permanent ingredient avoid must suppress");
  const afterExpiry = rankTopPicks({
    bites: pool.bites,
    dishes: pool.dishes,
    venues: pool.venues,
    hours: pool.hours,
    gps: PIONEER_GPS,
    slot: "lunch",
    now: LUNCH_NOW + 7 * 3600_000,
    profile: personas[15].profile,
    preferenceState: tempCooldownState,
    previousShownIds: [],
    snoozed: {},
  });
  assert.ok(
    afterExpiry.eligible.some((e) => e.dish.id === d("egg-prata")),
    "Temporary not_hungry_for_this cooldown should expire after 6h",
  );
  assert.ok(
    !afterExpiry.eligible.some((e) => e.dish.id === d("katong-laksa")),
    "Permanent ingredient avoid must NEVER resurface after cooldown expiry",
  );

  // Personalisation divergence at identical GPS (Profile 2 vs Profile 3)
  const spicyPicks = new Set(picksByName.get("2. Spicy lover, no beef") ?? []);
  const mildPicks = picksByName.get("3. Lighter-broth mild diner (same GPS as #2)") ?? [];
  const overlap = mildPicks.filter((id) => spicyPicks.has(id)).length;
  assert.ok(
    overlap === 0,
    `Expected 0 overlap between spicy & mild profiles at same GPS, got ${overlap}`,
  );

  // Specific safety & penalty assertions
  const nutFree = picksByName.get("7. Nut & shellfish-free diner") ?? [];
  assert.ok(!nutFree.includes(d("satay-peanut")) && !nutFree.includes(d("prawn-mee-close")));

  const conflicting =
    picksByName.get("9. Conflicting preferences (rich noodles, no coconut/spicy)") ?? [];
  assert.ok(!conflicting.includes(d("katong-laksa")));
  assert.ok(conflicting.includes(d("tonkotsu-ramen")));

  const sparse = picksByName.get("11. Sparse-data user (1 like, 1 dislike, 1 eaten <24h)") ?? [];
  assert.ok(sparse[0] !== d("chicken-rice"), "Recently eaten dish should not rank #1");
  assert.ok(!sparse.includes(d("mala-xiang-guo")));

  const heavy = picksByName.get("12. Heavy rejector + refresh + 3x skip") ?? [];
  assert.ok(!heavy.includes(d("bland-porridge-close")));
  assert.ok(!heavy.includes(d("prawn-mee-close")));
});
