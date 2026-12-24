import assert from "node:assert/strict";
import test from "node:test";

import {
  cuisineOptions,
  filterHereStalls,
  forYouReason,
  PRICE_BANDS,
  rankForYou,
  stallCuisines,
  stallPriceLabel,
  type HereStall,
} from "@/features/discover/mallMode";
import type { DishDetail, TasteVector } from "@/types/domain";

const NEUTRAL: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 6, rich: 7, aromatic: 6 };

function makeDish(overrides: Partial<DishDetail>): DishDetail {
  return {
    id: overrides.id ?? "d1",
    venueId: overrides.venueId ?? "v1",
    buildingId: overrides.buildingId ?? "b1",
    venueName: overrides.venueName ?? "Stall",
    unitNumber: "#01-01",
    floor: "1",
    name: overrides.name ?? "Dish",
    imageUrl: "",
    gallery: [],
    description: "",
    distanceMeters: overrides.distanceMeters ?? 150,
    rating: overrides.rating ?? 4.5,
    reviewCount: overrides.reviewCount ?? 12,
    price: overrides.price ?? 6.5,
    priceRange: "$",
    tasteTags: [],
    tasteVector: overrides.tasteVector ?? NEUTRAL,
    dietaryFlags: [],
    mustOrder: false,
    reviews: [],
    availabilityFlags: ["lunch", "dinner"],
    ...overrides,
  };
}

test("rankForYou prioritizes main meals over snacks/desserts at lunch & dinner and excludes closed stalls", () => {
  const pancake = makeDish({
    id: "pancake",
    venueId: "v-munchi",
    venueName: "Munchi Pancakes",
    name: "Homemade Pancake",
    rating: 4.9,
    reviewCount: 40,
  });
  const closedMain = makeDish({
    id: "closed-laksa",
    venueId: "v-closed",
    venueName: "Closed Laksa",
    name: "Katong Laksa",
    rating: 4.9,
    reviewCount: 80,
  });
  const openMain = makeDish({
    id: "open-chicken-rice",
    venueId: "v-open",
    venueName: "Tian Tian",
    name: "Hainanese Chicken Rice",
    rating: 4.4,
    reviewCount: 15,
  });
  const openMain2 = makeDish({
    id: "open-bak-kut-teh",
    venueId: "v-open-2",
    venueName: "Song Fa",
    name: "Bak Kut Teh",
    rating: 4.4,
    reviewCount: 12,
  });
  const openMain3 = makeDish({
    id: "open-char-kway-teow",
    venueId: "v-open-3",
    venueName: "Outram Park",
    name: "Char Kway Teow",
    rating: 4.3,
    reviewCount: 10,
  });

  const openStateByVenueId = new Map<string, "open" | "unknown" | "closed">([
    ["v-munchi", "open"],
    ["v-closed", "closed"],
    ["v-open", "open"],
    ["v-open-2", "open"],
    ["v-open-3", "open"],
  ]);

  const picks = rankForYou([pancake, closedMain, openMain, openMain2, openMain3], {
    tasteVector: { sweet: 4, spicy: 7, sour: 4, salty: 7, rich: 7, aromatic: 7 },
    dietaryFlags: [],
    mealSlot: "dinner",
    openStateByVenueId,
  });

  const ids = picks.map((p) => p.dish.id);
  assert.ok(!ids.includes("closed-laksa"), "Closed stall must be excluded when open mains exist");
  assert.ok(!ids.includes("pancake"), "Munchi Pancakes snack must not hijack dinner picks");
  assert.deepEqual(ids.sort(), ["open-bak-kut-teh", "open-char-kway-teow", "open-chicken-rice"]);
});

test("rankForYou applies likedDishes, distanceDecay, reserveFresh, and preferBuildingId", () => {
  const mk = (id: string, buildingId: string, distanceMeters: number) =>
    ({
      id,
      venueId: `v-${id}`,
      venueName: `Stall ${id}`,
      buildingId,
      name: `Laksa ${id}`,
      price: 5.5,
      distanceMeters,
      dietaryFlags: [],
      foodTypeTag: "noodles",
      tasteTags: ["spicy"],
      reviewCount: 2,
      tasteConfidence: 0.9,
      tasteVector: { sweet: 4, spicy: 7, sour: 4, salty: 7, rich: 7, aromatic: 7 },
    }) as unknown as Parameters<typeof rankForYou>[0][number];

  const d1 = mk("d1", "bldg-other", 80);
  const d2 = mk("d2", "bldg-mall", 300);
  const d3 = mk("d3", "bldg-mall", Number.NaN);

  const picks = rankForYou([d1, d2, d3], {
    tasteVector: { sweet: 4, spicy: 7, sour: 4, salty: 7, rich: 7, aromatic: 7 },
    dietaryFlags: [],
    preferBuildingId: "bldg-mall",
    likedDishes: [d1],
    reserveFresh: true,
    openness: "mix",
    distanceDecay: true,
    mealSlot: "lunch",
  });
  assert.equal(picks[0]?.dish.buildingId, "bldg-mall");

  const neutral = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
  assert.match(forYouReason(d1, neutral, "lunch"), /Popular here/);
  assert.match(
    forYouReason(
      { ...d1, tasteVector: { ...neutral, spicy: 8, rich: 8 } },
      { ...neutral, spicy: 8, rich: 8 },
      "dinner",
    ),
    /Spicy and rich, the way you like it/,
  );
  assert.match(
    forYouReason(
      { ...d1, tasteVector: { ...neutral, sweet: 2, sour: 2 } },
      { ...neutral, sweet: 2, sour: 2 },
    ),
    /Mild on sweet and sour, as you prefer/,
  );
  assert.match(
    forYouReason({ ...d1, tasteVector: neutral }, { ...neutral, spicy: 4 }),
    /Close to your palate/,
  );
  // Single-word axis match in joinWords(words.length === 1)
  assert.match(
    forYouReason({ ...d1, tasteVector: { ...neutral, spicy: 8 } }, { ...neutral, spicy: 8 }),
    /Spicy, the way you like it/,
  );

  // Fallback when <3 open dishes exist + favourites/adventurous openness
  const closedPicks = rankForYou([d1, d2], {
    tasteVector: { ...neutral, spicy: 8 },
    dietaryFlags: [],
    openness: "adventurous",
    openStateByVenueId: new Map([
      [d1.venueId, "closed"],
      [d2.venueId, "open"],
    ]),
  });
  assert.equal(closedPicks.length, 2);

  const stalls: HereStall[] = [
    { venue: { id: "v1" } as never, dishes: [{ ...d1, foodTypeTag: "Noodles", price: 4.5 }] },
    {
      venue: { id: "v2" } as never,
      dishes: [
        { ...d1, foodTypeTag: "Rice", price: 5.5 },
        { ...d1, foodTypeTag: "Rice", price: 9.0 },
      ],
    },
    { venue: { id: "v3" } as never, dishes: [{ ...d1, foodTypeTag: undefined, price: 0 }] },
  ];
  assert.equal(PRICE_BANDS.length, 3);
  assert.deepEqual(stallCuisines(stalls[0]), ["noodles"]);
  assert.deepEqual(cuisineOptions(stalls), ["noodles", "rice"]);
  assert.equal(filterHereStalls(stalls, {}).length, 3);
  assert.equal(filterHereStalls(stalls, { cuisine: "noodles" }).length, 1);
  assert.equal(filterHereStalls(stalls, { priceBand: "under5" }).length, 1);
  assert.equal(filterHereStalls(stalls, { priceBand: "5to8" }).length, 1);
  assert.equal(filterHereStalls(stalls, { priceBand: "8plus" }).length, 1);
  assert.equal(stallPriceLabel(stalls[0]), "S$4.50");
  assert.equal(stallPriceLabel(stalls[1]), "S$5.50 to 9.00");
  assert.equal(stallPriceLabel(stalls[2]), "");
});
