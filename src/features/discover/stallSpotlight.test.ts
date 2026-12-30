import assert from "node:assert/strict";
import test from "node:test";

import { selectTopPhotoRichStalls } from "@/features/discover/stallSpotlight";
import type { DishDetail, TasteVector, VenueSummary } from "@/types/domain";

const NEUTRAL: TasteVector = {
  sweet: 5,
  spicy: 5,
  sour: 5,
  salty: 5,
  rich: 5,
  aromatic: 5,
};

function makeVenue(id: string, name: string, overrides: Partial<VenueSummary> = {}): VenueSummary {
  return {
    id,
    buildingId: "b-1",
    name,
    unitNumber: "#01-01",
    floor: "L1",
    isOpen: true,
    liveCrowd: "low",
    topDishId: `${id}-d1`,
    operatingHours: "09:00-21:00",
    deliveryLinks: [],
    buildingName: "Jurong West Hawker Centre",
    distanceMeters: 250,
    cuisineTags: ["Local"],
    ...overrides,
  };
}

function makeDish(
  venueId: string,
  index: number,
  imageUrl: string,
  overrides: Partial<DishDetail> = {},
): DishDetail {
  return {
    id: `${venueId}-d${index}`,
    venueId,
    venueName: `Stall ${venueId}`,
    buildingId: "b-1",
    name: `Dish ${venueId} #${index}`,
    imageUrl,
    price: 5.5,
    priceRange: "$",
    rating: 4.5,
    reviewCount: 12,
    distanceMeters: 250,
    liveCrowd: "low",
    tasteTags: ["Savory"],
    tasteVector: NEUTRAL,
    dietaryFlags: [],
    mustOrder: index === 1,
    availabilityFlags: ["available"],
    gallery: imageUrl ? [imageUrl] : [],
    reviews: [],
    unitNumber: "#01-01",
    floor: "L1",
    ...overrides,
  };
}

test("selectTopPhotoRichStalls ranks stalls by verified unique dish photo count, omitting four or fewer", () => {
  const venues = [
    makeVenue("v1", "One Photo Stall"),
    makeVenue("v2", "Five Photo Stall"),
    makeVenue("v3", "Zero Photo Stall"),
    makeVenue("v4", "Four Photo Stall"),
    makeVenue("v5", "Six Photo Stall"),
    makeVenue("v6", "Three Photo Stall"),
    makeVenue("v7", "Two Photo Stall"),
  ];

  const dishesByVenueId = new Map<string, DishDetail[]>([
    ["v1", [makeDish("v1", 1, "https://cdn.example.com/v1-1.jpg")]],
    ["v2", [1, 2, 3, 4, 5].map((i) => makeDish("v2", i, `https://cdn.example.com/v2-${i}.jpg`))],
    ["v3", [makeDish("v3", 1, ""), makeDish("v3", 2, "https://images.unsplash.com/photo-12345")]],
    [
      "v4",
      [
        makeDish("v4", 1, "https://cdn.example.com/v4-1.jpg"),
        makeDish("v4", 2, "https://cdn.example.com/v4-2.jpg"),
        makeDish("v4", 3, "https://cdn.example.com/v4-3.jpg"),
        makeDish("v4", 4, "https://cdn.example.com/v4-4.jpg"),
        // Duplicate URL should not inflate count
        makeDish("v4", 5, "https://cdn.example.com/v4-4.jpg"),
      ],
    ],
    ["v5", [1, 2, 3, 4, 5, 6].map((i) => makeDish("v5", i, `https://cdn.example.com/v5-${i}.jpg`))],
    ["v6", [1, 2, 3].map((i) => makeDish("v6", i, `https://cdn.example.com/v6-${i}.jpg`))],
    ["v7", [1, 2].map((i) => makeDish("v7", i, `https://cdn.example.com/v7-${i}.jpg`))],
  ]);

  const result = selectTopPhotoRichStalls({ venues, dishesByVenueId });
  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map((item) => item.id),
    ["v5", "v2"],
  );
  assert.equal(result[0]?.photoDishCount, 6);
  assert.equal(result[1]?.photoDishCount, 5);
});

test("selectTopPhotoRichStalls skips repeating hero dish in strip when >3 dish photos and no venue cover", () => {
  const venue = makeVenue("v-hero", "Ah Huat Laksa", { imageUrl: undefined });
  const dishesByVenueId = {
    "v-hero": [1, 2, 3, 4, 5].map((i) =>
      makeDish("v-hero", i, `https://cdn.example.com/laksa-${i}.jpg`),
    ),
  };

  const [item] = selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId });
  assert.ok(item);
  assert.equal(item.heroImageUrl, "https://cdn.example.com/laksa-1.jpg");
  assert.equal(item.stripDishes[0]?.id, "v-hero-d2");
  assert.equal(item.stripDishes.length, 4);
});

test("selectTopPhotoRichStalls keeps all dish photos in strip when venue has its own cover and omits distance when requested", () => {
  const venue = makeVenue("v-cover", "KNS Restaurant", {
    imageUrl: "https://cdn.example.com/kns-cover.jpg",
    googleRating: 4.3,
    googleReviewCount: 512,
  });
  const dishesByVenueId = {
    "v-cover": [1, 2, 3, 4].map((i) =>
      makeDish("v-cover", i, `https://cdn.example.com/kns-${i}.jpg`),
    ),
  };

  const [item] = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId,
    omitDistance: true,
  });
  assert.ok(item);
  assert.equal(item.heroImageUrl, "https://cdn.example.com/kns-cover.jpg");
  assert.equal(item.stripDishes[0]?.id, "v-cover-d1");
  assert.equal(item.stripDishes.length, 4);
  assert.equal(item.rating, 4.3);
  assert.equal(item.reviewCount, 512);
  assert.equal(item.locationLabel, "#01-01, Jurong West Hawker Centre");
});

function menu(id: string, count = 5) {
  return Array.from({ length: count }, (_, i) =>
    makeDish(id, i + 1, `https://cdn.example.com/${id}-${i + 1}.jpg`),
  );
}

test("only the five most photographed qualifying stalls appear", () => {
  const venues = Array.from({ length: 7 }, (_, i) => makeVenue(String(i), String(i)));
  const dishesByVenueId = new Map(venues.map((venue, i) => [venue.id, menu(venue.id, 5 + i)]));
  const result = selectTopPhotoRichStalls({ venues, dishesByVenueId });
  assert.deepEqual(
    result.map((item) => item.photoDishCount),
    [11, 10, 9, 8, 7],
  );
});

test("four photos cannot qualify via duplicate covers, logos, stock, or CDN variants", () => {
  const dishes = menu("a", 4);
  const duplicate = dishes[0]!.imageUrl + "?w=160#tile";
  const select = (overrides: Partial<VenueSummary>, items = dishes) =>
    selectTopPhotoRichStalls({
      venues: [makeVenue("a", "A", overrides)],
      dishesByVenueId: { a: items },
    });
  assert.deepEqual(select({}), []);
  assert.deepEqual(select({ imageUrl: duplicate }), []);
  assert.deepEqual(select({ imageUrl: "https://images.unsplash.com/photo-12345" }), []);
  assert.deepEqual(
    select({
      imageUrl: "https://cdn.example.com/logo.jpg",
      logoUrl: "https://cdn.example.com/logo.jpg",
    }),
    [],
  );
  assert.deepEqual(select({}, [...dishes, makeDish("a", 5, duplicate)]), []);
  const [card] = select({ imageUrl: duplicate }, menu("a"));
  assert.ok(card);
  assert.equal(card.isVenueCover, false);
  assert.equal(card.stripDishes.length, 4);
  assert.ok(card.stripDishes.every((dish) => dish.id !== card.heroDish.id));
});

test("dietary rules apply before ranking branches and selecting the hero", () => {
  const excluded = menu("a", 8);
  const allowed = menu("b").map((dish) => ({
    ...dish,
    dietaryFlags: ["halal", "vegetarian"] as DishDetail["dietaryFlags"],
  }));
  const venues = [makeVenue("a", "Same brand"), makeVenue("b", "Same brand")];
  const [card] = selectTopPhotoRichStalls({
    venues,
    dishesByVenueId: { a: excluded, b: allowed },
    dietaryPreferences: ["halal", "vegetarian"],
  });
  assert.equal(card?.venue.id, "b");
  allowed[0]!.dietaryFlags = ["halal"];
  venues[1]!.imageUrl = allowed[0]!.imageUrl;
  assert.deepEqual(
    selectTopPhotoRichStalls({
      venues,
      dishesByVenueId: { a: excluded, b: allowed },
      dietaryPreferences: ["halal", "vegetarian"],
    }),
    [],
  );
});

test("address and unit display once, with no dish ratings substituted for venue data", () => {
  for (const overrides of [{ googleRating: 4.5 }, { googleReviewCount: 123 }, {}]) {
    const venue = makeVenue("a", "A", { address: "Test Street", ...overrides });
    const [item] = selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId: { a: menu("a") } });
    assert.equal(item?.locationLabel, "#01-01, Test Street · 250 m");
    assert.equal(item?.rating, undefined);
    assert.equal(item?.reviewCount, 0);
  }
});

test("uses live userOrigin coordinate distance over grid-skewed server distanceMeters", () => {
  const venue = makeVenue("a", "A", {
    address: "Pioneer Mall",
    latitude: 1.3418,
    longitude: 103.6972,
    distanceMeters: 620,
  });
  const [item] = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId: { a: menu("a") },
    userOrigin: { latitude: 1.3418, longitude: 103.6972 },
  });
  assert.equal(item?.locationLabel, "#01-01, Pioneer Mall");
});
