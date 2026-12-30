import assert from "node:assert/strict";
import test from "node:test";

import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import type { DishDetail } from "@/types/domain";
import { curateOnboardingPool } from "./tastePicks";

function makeDish(id: string, venueId: string, name: string): DishDetail {
  return {
    id,
    venueId,
    buildingId: "bld-1",
    venueName: `Stall ${venueId}`,
    unitNumber: "",
    floor: "",
    name,
    imageUrl: `https://cdn.example.com/${id}.jpg`,
    gallery: [],
    distanceMeters: 100,
    rating: 4.5,
    reviewCount: 10,
    price: 6,
    priceRange: "S$6.00",
    tasteTags: [],
    tasteVector: { ...NEUTRAL_TASTE_VECTOR },
    dietaryFlags: [],
    mustOrder: false,
    availabilityFlags: [],
    reviews: [],
  };
}

test("curateOnboardingPool caps dishes per venue and filters standalone drinks/sides/bundles", () => {
  const input = [
    makeDish("d1", "v1", "Ice Mountain Drinking Water"),
    makeDish("d2", "v1", "Coca-Cola Zero Sugar (Large)"),
    makeDish("d3", "v1", "Breakfast Deluxe"),
    makeDish("d4", "v1", "Buttermilk Chicken McWrap"),
    makeDish("d5", "v1", "Chicken Muffin"),
    makeDish("d6", "v2", "Homemade Peanut"),
    makeDish("d7", "v2", "Earl Grey Munchi"),
    makeDish("d8", "v2", "Milo Dinosaur Munchi"),
    makeDish("d9", "v3", "Family Set (9 Pcs)"),
    makeDish("d10", "v3", "Fish & Chips"),
  ];

  const curated = curateOnboardingPool(input, { maxPerVenue: 2 });
  assert.deepEqual(
    curated.map((d) => d.id),
    ["d3", "d6", "d10", "d4", "d7"],
  );
});

test("curateOnboardingPool falls back cleanly when every dish matches the non-meal pattern", () => {
  const input = [makeDish("d1", "v1", "Ice Mountain Drinking Water")];
  const curated = curateOnboardingPool(input, { maxPerVenue: 2 });
  assert.deepEqual(
    curated.map((d) => d.id),
    ["d1"],
  );
});
