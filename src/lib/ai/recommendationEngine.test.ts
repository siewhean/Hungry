import assert from "node:assert/strict";
import test from "node:test";

import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import {
  classifyDishCourse,
  classifyVenueTier,
  getFoodFamilyKey,
} from "@/features/discover/dishCourse";
import {
  appendRankedPages,
  rankEndlessPageBites,
  recommendBites,
} from "@/lib/ai/recommendationEngine";
import type { Bite } from "@/lib/services/types";
import type { DishDetail, TasteVector } from "@/types/domain";

function makeDish(overrides: Partial<DishDetail> & { id: string; name: string }): DishDetail {
  return {
    venueId: `venue-${overrides.id}`,
    venueName: `Stall ${overrides.id}`,
    buildingId: "b1",
    unitNumber: "#01-01",
    price: 5.5,
    description: overrides.name,
    imageUrl: "https://cdn.hungry.sg/dish.jpg",
    tasteVector: { sweet: 3, spicy: 8, sour: 3, salty: 7, rich: 7, aromatic: 8 },
    tasteConfidence: 1,
    dietaryFlags: [],
    availabilityFlags: ["lunch", "dinner"],
    reviewCount: 25,
    rating: 4.6,
    distanceMeters: 200,
    ...overrides,
  } as DishDetail;
}

function makeBite(dish: DishDetail): Bite {
  return {
    id: `bite-${dish.id}`,
    authorId: `author-${dish.venueId}`,
    authorName: dish.venueName,
    dishId: dish.id,
    dishName: dish.name,
    venueId: dish.venueId,
    venueName: dish.venueName,
    unitNumber: dish.unitNumber,
    buildingId: dish.buildingId,
    buildingName: dish.venueName,
    photoUrl: dish.imageUrl,
    imageSourceType: "dish",
    caption: dish.description ?? dish.name,
    tasteStamp: dish.tasteVector,
    cravingCount: dish.reviewCount,
    savedCount: 4,
    distanceMeters: dish.distanceMeters,
    rating: dish.rating,
    price: dish.price,
    foodTypeTag: dish.foodTypeTag,
    course: dish.course,
    expiresAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
  };
}

const spicyLover: TasteVector = {
  sweet: 2,
  spicy: 9,
  sour: 4,
  salty: 7,
  rich: 7,
  aromatic: 8,
};

test("recommendBites prioritises food dishes over desserts and drinks while keeping treats in the feed", () => {
  const dishes: DishDetail[] = [
    makeDish({ id: "d1", name: "Iced Kopi Latte", course: "drink", rating: 4.9, reviewCount: 80 }),
    makeDish({
      id: "d2",
      name: "Ondeh Ondeh Cake",
      course: "dessert & bakery",
      rating: 4.9,
      reviewCount: 70,
    }),
    makeDish({ id: "f1", name: "Katong Laksa", course: "main", venueId: "v1" }),
    makeDish({ id: "f2", name: "Mala Xiang Guo", course: "main", venueId: "v2" }),
    makeDish({ id: "f3", name: "Nasi Lemak", course: "main", venueId: "v3" }),
    makeDish({ id: "f4", name: "Curry Chicken Rice", course: "main", venueId: "v4" }),
    makeDish({ id: "f5", name: "Wanton Mee", course: "main", venueId: "v5" }),
  ];
  const dishMap = new Map(dishes.map((d) => [d.id, d]));
  const bites = dishes.map(makeBite);

  const { bites: ranked } = recommendBites(bites, dishMap, {
    tasteVector: spicyLover,
    coursePolicy: "foodFirst",
    reserveFresh: false,
  });

  // First 4 slots must all be food dishes.
  const firstFourCourses = ranked
    .slice(0, 4)
    .map((b) => classifyDishCourse(b, dishMap.get(b.dishId)));
  assert.deepEqual(firstFourCourses, ["food", "food", "food", "food"]);

  // Desserts and drinks are still included in the output.
  assert.equal(ranked.length, dishes.length);
  assert.ok(ranked.some((b) => b.dishId === "d1"));
  assert.ok(ranked.some((b) => b.dishId === "d2"));
});

test("recommendBites spaces out same-stall and same-food-family dishes", () => {
  const dishes: DishDetail[] = [
    makeDish({ id: "cr1", name: "Tian Tian Chicken Rice", venueId: "v1", distanceMeters: 100 }),
    makeDish({ id: "cr2", name: "Boon Tong Kee Chicken Rice", venueId: "v1", distanceMeters: 110 }),
    makeDish({ id: "cr3", name: "Ah Tai Chicken Rice", venueId: "v2", distanceMeters: 120 }),
    makeDish({ id: "l1", name: "Katong Laksa", venueId: "v3", distanceMeters: 150 }),
    makeDish({ id: "p1", name: "Roti Prata", venueId: "v4", distanceMeters: 160 }),
  ];
  const dishMap = new Map(dishes.map((d) => [d.id, d]));
  const bites = dishes.map(makeBite);

  const { bites: ranked } = recommendBites(bites, dishMap, {
    tasteVector: spicyLover,
    reserveFresh: false,
  });

  // Adjacent items should not share the same food family when alternatives exist.
  assert.notEqual(
    getFoodFamilyKey(ranked[0], dishMap.get(ranked[0].dishId)),
    getFoodFamilyKey(ranked[1], dishMap.get(ranked[1].dishId)),
  );
  // Same venue v1 should not appear twice consecutively.
  assert.notEqual(ranked[0].venueId, ranked[1].venueId);
});

test("recommendBites ranks by taste preference inside area geofence without distance sorting", () => {
  const nearWeakMatch = makeDish({
    id: "near-weak",
    name: "Plain Steamed Chicken",
    venueId: "v1",
    distanceMeters: 80,
    tasteVector: { sweet: 1, spicy: 0, sour: 1, salty: 3, rich: 2, aromatic: 2 },
  });
  const farStrongMatch = makeDish({
    id: "far-strong",
    name: "Mala Xiang Guo",
    venueId: "v2",
    distanceMeters: 2200,
    tasteVector: { sweet: 2, spicy: 9, sour: 4, salty: 7, rich: 7, aromatic: 8 },
  });
  const dishMap = new Map([nearWeakMatch, farStrongMatch].map((d) => [d.id, d]));

  const { bites: ranked } = recommendBites(
    [makeBite(nearWeakMatch), makeBite(farStrongMatch)],
    dishMap,
    {
      tasteVector: spicyLover,
      reserveFresh: false,
    },
  );
  assert.equal(ranked[0].dishId, "far-strong");

  // With 8 equally-matched dishes, different sessionSeeds produce different top orders.
  const pool = Array.from({ length: 8 }, (_, i) =>
    makeDish({
      id: `eq-${i}`,
      name: `Dish ${i}`,
      venueId: `v-${i}`,
      buildingId: `b-${i}`,
      foodTypeTag: `type-${i}`,
      distanceMeters: 200,
    }),
  );
  const eqMap = new Map(pool.map((d) => [d.id, d]));
  const eqBites = pool.map(makeBite);
  const run1 = recommendBites(eqBites, eqMap, {
    tasteVector: spicyLover,
    sessionSeed: 101,
    reserveFresh: false,
  }).bites.map((b) => b.dishId);
  const run2 = recommendBites(eqBites, eqMap, {
    tasteVector: spicyLover,
    sessionSeed: 202,
    reserveFresh: false,
  }).bites.map((b) => b.dishId);

  assert.notDeepEqual(run1, run2);
});

test("recommendBites rotates fatigued dishes while keeping strong taste matches ahead of weak ones", () => {
  const now = 1_000_000_000;
  const strongSeen = makeDish({
    id: "strong-seen",
    name: "Katong Laksa",
    venueId: "v1",
    buildingId: "b1",
    tasteVector: spicyLover,
  });
  const strongFresh = makeDish({
    id: "strong-fresh",
    name: "Sichuan Mala",
    venueId: "v2",
    buildingId: "b2",
    tasteVector: spicyLover,
  });
  const weakFresh = makeDish({
    id: "weak-fresh",
    name: "Plain Porridge",
    venueId: "v3",
    buildingId: "b3",
    tasteVector: { sweet: 1, spicy: 0, sour: 0, salty: 2, rich: 1, aromatic: 1 },
  });
  const dishMap = new Map([strongSeen, strongFresh, weakFresh].map((d) => [d.id, d]));

  const { bites: ranked } = recommendBites(
    [makeBite(strongSeen), makeBite(weakFresh), makeBite(strongFresh)],
    dishMap,
    {
      tasteVector: spicyLover,
      recentImpressions: {
        "strong-seen": { count: 3, lastSeenAt: now - 60_000 },
      },
      now,
      reserveFresh: false,
    },
  );

  // Fresh strong match beats fatigued strong match, and fatigued strong match still beats weak match.
  assert.deepEqual(
    ranked.map((b) => b.dishId),
    ["strong-fresh", "strong-seen", "weak-fresh"],
  );
});

test("recommendBites boosts meal-period and in-session liked families and spreads buildings", () => {
  const d1 = makeDish({ id: "d1", name: "Kaya Toast", venueId: "v1", buildingId: "mall-a" });
  const d2 = makeDish({ id: "d2", name: "Chilli Crab", venueId: "v2", buildingId: "mall-a" });
  const d3 = makeDish({ id: "d3", name: "Satay", venueId: "v3", buildingId: "mall-a" });
  const d4 = makeDish({ id: "d4", name: "Wanton Mee", venueId: "v4", buildingId: "mall-b" });
  const dishMap = new Map([d1, d2, d3, d4].map((d) => [d.id, d]));

  const { bites: breakfastRanked } = recommendBites(
    [makeBite(d2), makeBite(d3), makeBite(d4), makeBite(d1)],
    dishMap,
    {
      tasteVector: spicyLover,
      mealPeriod: "breakfast",
      sessionLikedFamilies: new Set(["toast"]),
      reserveFresh: false,
    },
  );

  assert.equal(breakfastRanked[0].dishId, "d1");
  // Should not place 3 mall-a dishes consecutively when mall-b is available in band.
  assert.ok(breakfastRanked.slice(0, 3).some((b) => b.buildingId === "mall-b"));
});

test("recommendBites keeps food dishes ahead of 5-star drinks/desserts and mixes hawker with restaurant", () => {
  const topDrink = makeDish({
    id: "dr1",
    name: "M-Yuzu Green Milk Tea",
    venueName: "KOI Thé",
    venueId: "v-koi",
    rating: 5.0,
    reviewCount: 200,
    course: "drink",
  });
  const foodItems: DishDetail[] = [
    makeDish({ id: "r1", name: "Big Mac", venueId: "v-r1", buildingId: "b1", rating: 4.5 }),
    makeDish({ id: "r2", name: "Tonkotsu Ramen", venueId: "v-r2", buildingId: "b2", rating: 4.5 }),
    makeDish({ id: "r3", name: "Pasta Carbonara", venueId: "v-r3", buildingId: "b3", rating: 4.5 }),
    makeDish({ id: "h1", name: "Katong Laksa", venueId: "v-h1", buildingId: "bh1", rating: 4.4 }),
    makeDish({ id: "h2", name: "Nasi Lemak", venueId: "v-h2", buildingId: "bh2", rating: 4.4 }),
    makeDish({ id: "h3", name: "Wanton Mee", venueId: "v-h3", buildingId: "bh3", rating: 4.4 }),
  ];
  const all = [topDrink, ...foodItems];
  const dishMap = new Map(all.map((d) => [d.id, d]));
  const bites = all.map((d) => ({
    ...makeBite(d),
    buildingType: d.id.startsWith("h") ? "hawker_centre" : "mall",
  }));

  const { bites: ranked } = recommendBites(bites, dishMap, {
    tasteVector: spicyLover,
    coursePolicy: "foodFirst",
    reserveFresh: false,
  });

  // First 6 slots must all be food dishes (the 5-star drink appears at the end).
  assert.deepEqual(
    ranked.slice(0, 6).map((b) => classifyDishCourse(b, dishMap.get(b.dishId))),
    ["food", "food", "food", "food", "food", "food"],
  );
  assert.equal(ranked[6].dishId, "dr1");

  // Hawker food dishes must be interleaved (at least 1 hawker dish in first 3 slots).
  const firstThreeTiers = ranked.slice(0, 3).map((b) => classifyVenueTier(b));
  assert.ok(firstThreeTiers.includes("hawker"));
  assert.ok(firstThreeTiers.includes("restaurant"));
});

test("rankEndlessPageBites never duplicates existing dishes and respects seam diversity", () => {
  const existingDishes = [
    makeDish({ id: "e1", name: "Katong Laksa", venueId: "v-seam", course: "main" }),
  ];
  const newDishes = [
    makeDish({ id: "e1", name: "Katong Laksa", venueId: "v-seam", course: "main" }),
    makeDish({ id: "n1", name: "Sungei Road Laksa", venueId: "v-seam", course: "main" }),
    makeDish({ id: "n2", name: "Nasi Lemak", venueId: "v-other", course: "main" }),
  ];
  const dishMap = new Map([...existingDishes, ...newDishes].map((d) => [d.id, d]));

  const tail = rankEndlessPageBites(
    newDishes.map(makeBite),
    existingDishes.map(makeBite),
    dishMap,
    { tasteVector: NEUTRAL_TASTE_VECTOR, reserveFresh: false },
  );

  assert.equal(tail.length, 2);
  assert.ok(!tail.some((b) => b.dishId === "e1"));
  assert.equal(tail[0].dishId, "n2");
});

test("appendRankedPages strictly preserves earlier pages even when later pages have higher-rated dishes", () => {
  const prefixDishes = [makeDish({ id: "p1", name: "Laksa", venueId: "v1", rating: 4.1 })];
  const page0Dishes = [
    makeDish({ id: "a1", name: "Chicken Rice", venueId: "v2", rating: 4.2 }),
    makeDish({ id: "a2", name: "Wanton Mee", venueId: "v3", rating: 4.2 }),
  ];
  const page1Dishes = [
    makeDish({ id: "b1", name: "Chilli Crab", venueId: "v4", rating: 5.0, reviewCount: 500 }),
  ];
  const dishMap = new Map([...prefixDishes, ...page0Dishes, ...page1Dishes].map((d) => [d.id, d]));

  const prefix = prefixDishes.map(makeBite);
  const page0 = page0Dishes.map(makeBite);
  const page1 = page1Dishes.map(makeBite);

  const afterPage0 = appendRankedPages(prefix, [page0], dishMap, {
    tasteVector: spicyLover,
    reserveFresh: false,
  });
  const afterPage1 = appendRankedPages(prefix, [page0, page1], dishMap, {
    tasteVector: spicyLover,
    reserveFresh: false,
  });

  // Every card from afterPage0 must remain at its exact same index after page1 arrives.
  assert.deepEqual(
    afterPage1.slice(0, afterPage0.length).map((b) => b.dishId),
    afterPage0.map((b) => b.dishId),
  );
  assert.equal(afterPage1[afterPage1.length - 1].dishId, "b1");
});

test("before a palate is set, the server's better meal picks lead", () => {
  const dishes = [0.2, undefined, 0.9].map((mealScore, index) =>
    makeDish({ id: `meal-${index}`, name: `Chicken Rice ${index}`, mealScore }),
  );
  const { bites } = recommendBites(dishes.map(makeBite), new Map(dishes.map((d) => [d.id, d])), {
    tasteVector: NEUTRAL_TASTE_VECTOR,
    mealSlot: "lunch",
  });
  assert.deepEqual(
    bites.map((bite) => bite.dishId),
    ["meal-2", "meal-0", "meal-1"],
  );
});

test("a dish outside the feed is judged by its own dietary flags, and unknown flags are never safe", () => {
  const dishes = ["halal", "plain", "unknown"].map((id) => makeDish({ id, name: `${id} rice` }));
  const [halal, plain, unknown] = dishes.map(makeBite);
  const page: Bite[] = [
    { ...halal, dietaryFlags: ["halal"] },
    { ...plain, dietaryFlags: [] },
    { ...unknown, dietaryFlags: undefined },
  ];
  const options = { tasteVector: NEUTRAL_TASTE_VECTOR, dietaryFlags: ["halal" as const] };
  const shown = (bites: Bite[]) => bites.map((bite) => bite.dishId);
  assert.deepEqual(shown(recommendBites(page, new Map(), options).bites), ["halal"]);
  assert.deepEqual(shown(rankEndlessPageBites(page, [], new Map(), options)), ["halal"]);
});
