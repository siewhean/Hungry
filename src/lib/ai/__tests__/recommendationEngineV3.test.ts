import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { recommendBites } from "../recommendationEngine";
import { updateTasteClusters } from "../multiInterestTaste";
import type { Bite } from "@/lib/services/types";
import type { DishDetail, TasteVector } from "@/types/domain";

const MALA_VEC: TasteVector = { sweet: 1, spicy: 9, sour: 1, salty: 8.5, rich: 8.5, aromatic: 9 };
const FISH_SOUP_VEC: TasteVector = {
  sweet: 1,
  spicy: 0.5,
  sour: 1,
  salty: 5.5,
  rich: 2,
  aromatic: 4.5,
};
const GENERIC_VEC: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
const LAKSA_VEC: TasteVector = {
  sweet: 2.5,
  spicy: 6,
  sour: 1,
  salty: 6.5,
  rich: 8.5,
  aromatic: 9,
};

function makeBite(id: string, name: string, venueId: string, overrides?: Partial<Bite>): Bite {
  const now = new Date().toISOString();
  return {
    id: `bite-${id}`,
    authorId: `author-${venueId}`,
    authorName: `Stall ${venueId}`,
    dishId: id,
    dishName: name,
    venueId,
    venueName: `Stall ${venueId}`,
    unitNumber: "#01-01",
    buildingId: `b-${venueId}`,
    buildingName: `Hawker ${venueId}`,
    photoUrl: "https://example.com/photo.jpg",
    imageSourceType: "dish",
    caption: name,
    tasteStamp: GENERIC_VEC,
    tasteConfidence: 0.9,
    cravingCount: 10,
    savedCount: 2,
    rating: 4.3,
    price: 6,
    cuisineTags: ["chinese"],
    foodTypeTag: name,
    expiresAt: now,
    createdAt: now,
    ...overrides,
  };
}

function makeDish(
  id: string,
  name: string,
  venueId: string,
  vec: TasteVector,
  conf = 0.9,
): DishDetail {
  return {
    id,
    name,
    venueId,
    venueName: `Stall ${venueId}`,
    buildingId: `b-${venueId}`,
    unitNumber: "#01-01",
    floor: "L1",
    description: name,
    price: 6,
    priceRange: "$",
    distanceMeters: 500,
    rating: 4.3,
    reviewCount: 10,
    tasteTags: [],
    cuisineTags: ["chinese"],
    foodTypeTag: name,
    dietaryFlags: [],
    tasteVector: vec,
    tasteConfidence: conf,
    imageUrl: "https://example.com/photo.jpg",
    mustOrder: false,
    gallery: [],
    availabilityFlags: [],
    reviews: [],
  };
}

describe("recommendationEngine v3", () => {
  it("penalizes sessionHiddenFamilies instead of boosting them", () => {
    const bites = [
      makeBite("d1", "Chicken Rice", "v1", {
        tasteStamp: GENERIC_VEC,
        foodTypeTag: "Chicken Rice",
      }),
      makeBite("d2", "Wanton Mee", "v2", { tasteStamp: GENERIC_VEC, foodTypeTag: "Wanton Mee" }),
    ];
    const dishes = [
      makeDish("d1", "Chicken Rice", "v1", GENERIC_VEC, 0.9),
      makeDish("d2", "Wanton Mee", "v2", GENERIC_VEC, 0.9),
    ];

    const dishMap = new Map(dishes.map((d) => [d.id, d]));
    const res = recommendBites(bites, dishMap, {
      tasteVector: { sweet: 2, spicy: 3, sour: 2, salty: 6, rich: 5, aromatic: 7 },
      sessionHiddenFamilies: new Set(["chicken rice"]),
      // Fixed: at supper the supper-dish bonus is larger than the hide penalty.
      mealSlot: "lunch",
      sessionSeed: 0,
      reserveFresh: false,
    });
    assert.equal(res.bites[0].dishId, "d2");
  });

  it("ranks opposing multi-interest cravings above neutral dishes", () => {
    let clusters = updateTasteClusters([], MALA_VEC, 1, "dinner", "2026-12-18T10:00:00.000Z");
    clusters = updateTasteClusters(clusters, FISH_SOUP_VEC, 1, "lunch", "2026-12-18T10:05:00.000Z");

    const bites = [
      makeBite("d-gen", "Mystery Stew", "v1", { tasteStamp: GENERIC_VEC }),
      makeBite("d-mala", "Mala Xiang Guo", "v2", { tasteStamp: MALA_VEC }),
      makeBite("d-fish", "Sliced Fish Soup", "v3", { tasteStamp: FISH_SOUP_VEC }),
    ];
    const dishes = [
      makeDish("d-gen", "Mystery Stew", "v1", GENERIC_VEC, 0.9),
      makeDish("d-mala", "Mala Xiang Guo", "v2", MALA_VEC, 0.9),
      makeDish("d-fish", "Sliced Fish Soup", "v3", FISH_SOUP_VEC, 0.9),
    ];

    const dishMap = new Map(dishes.map((d) => [d.id, d]));
    const res = recommendBites(bites, dishMap, {
      tasteVector: { sweet: 2, spicy: 4, sour: 1, salty: 6, rich: 5, aromatic: 6 },
      tasteClusters: clusters,
      sessionSeed: 0,
      reserveFresh: false,
    });
    const topTwo = new Set(res.bites.slice(0, 2).map((b) => b.dishId));
    assert.ok(topTwo.has("d-mala") && topTwo.has("d-fish"));
  });

  it("lifts dishes matching active search intent and scores endless-rail bites by taste", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    const bites = [
      makeBite("d-other", "Plain Noodles", "v1", { tasteStamp: GENERIC_VEC, tasteConfidence: 0.9 }),
      makeBite("d-laksa", "Katong Laksa", "v2", {
        tasteStamp: LAKSA_VEC,
        tasteConfidence: 0.9,
        cuisineTags: ["peranakan"],
        foodTypeTag: "Laksa",
      }),
    ];

    // Pass empty DishDetail map to simulate endless-rail catalog bites without DishDetail hydration.
    const res = recommendBites(bites, new Map(), {
      tasteVector: LAKSA_VEC,
      sessionIntents: [
        {
          id: "si-1",
          query: "laksa",
          foodFamily: "laksa",
          cuisineTag: "peranakan",
          tasteVector: LAKSA_VEC,
          weight: 1,
          source: "search_query",
          createdAt: "2026-12-18T11:45:00.000Z",
        },
      ],
      now,
      sessionSeed: 0,
      reserveFresh: false,
    });
    assert.equal(res.bites[0].dishId, "d-laksa");
  });
});
