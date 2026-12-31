import assert from "node:assert/strict";
import test from "node:test";

import type { CatalogRawDishCard } from "@/lib/services/catalog";
import { rankTopResultsForUser } from "./rankTopResultsForUser";

const makeCard = (
  id: string,
  venueId: string,
  overrides: Partial<CatalogRawDishCard> = {},
): CatalogRawDishCard => ({
  id,
  name: `Dish ${id}`,
  venueId,
  buildingId: "b1",
  venueName: `Stall ${venueId}`,
  price: 6,
  priceRange: "$",
  distanceMeters: 250,
  rating: 4.2,
  reviewCount: 15,
  tasteVector: { sweet: 2, spicy: 2, sour: 2, salty: 5, rich: 4, aromatic: 4 },
  tasteConfidence: 0.85,
  cuisineTags: ["chinese"],
  sectionTags: ["mains"],
  dietaryFlags: [],
  verificationStatus: "approved",
  menuRightsStatus: "licensed",
  mediaRightsStatus: "brand_official",
  ...overrides,
});

test("rankTopResultsForUser prioritizes liked dishes and matching palate in browse mode", () => {
  const spicy = makeCard("spicy", "v1", {
    tasteVector: { sweet: 1, spicy: 9, sour: 2, salty: 6, rich: 6, aromatic: 8 },
    rating: 4.3,
  });
  const mild = makeCard("mild", "v2", {
    tasteVector: { sweet: 7, spicy: 0, sour: 1, salty: 2, rich: 2, aromatic: 2 },
    rating: 4.8,
  });
  const ranked = rankTopResultsForUser([mild, spicy], {
    hasQuery: false,
    trustedPalate: { sweet: 1, spicy: 9, sour: 2, salty: 6, rich: 6, aromatic: 8 },
    likedDishIds: new Set(["spicy"]),
  });
  assert.equal(ranked[0]?.id, "spicy");
});

test("rankTopResultsForUser places dismissed dishes after non-dismissed dishes", () => {
  const dismissed = makeCard("dismissed", "v1", { rating: 4.9 });
  const fresh = makeCard("fresh", "v2", { rating: 4.1 });
  const ranked = rankTopResultsForUser([dismissed, fresh], {
    hasQuery: true,
    dismissedDishIds: new Set(["dismissed"]),
  });
  assert.deepEqual(
    ranked.map((item) => item.id),
    ["fresh", "dismissed"],
  );
});

test("rankTopResultsForUser preserves empty arrays", () => {
  assert.deepEqual(rankTopResultsForUser([], { hasQuery: false }), []);
});
