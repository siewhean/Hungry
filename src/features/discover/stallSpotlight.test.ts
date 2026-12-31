import assert from "node:assert/strict";
import test from "node:test";

import {
  remainingFeaturedPhotos,
  bayesianStallRating,
  canonicalFeaturedBrandKey,
  computeStallPersonalScore,
  selectTopPhotoRichStalls,
} from "@/features/discover/stallSpotlight";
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
    operatingHours: "Mon-Sun 24 hours",
    deliveryLinks: [],
    buildingName: "Jurong West Hawker Centre",
    distanceMeters: 250,
    cuisineTags: ["Local"],
    mediaRightsStatus: "brand_official",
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
    mediaRightsStatus: "brand_official",
    heroEligible: true,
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

test("a licensed but unscored venue cover cannot supply the fifth photo or replace an approved dish hero", () => {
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

  assert.deepEqual(selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId }), []);
  dishesByVenueId["v-cover"].push(makeDish("v-cover", 5, "https://cdn.example.com/kns-5.jpg"));
  const [item] = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId,
    omitDistance: true,
  });
  assert.ok(item);
  assert.equal(item.heroImageUrl, "https://cdn.example.com/kns-1.jpg");
  assert.equal(item.stripDishes[0]?.id, "v-cover-d2");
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

const certified: Pick<DishDetail, "certificationStatus" | "dietaryClaims"> = {
  certificationStatus: "muis_halal",
  dietaryClaims: [
    {
      requirement: "halal",
      status: "verified",
      scope: "outlet",
      sourceType: "certification",
      sourceReference: "fixture-certificate",
      verifiedAt: "2020-01-01T00:00:00Z",
      expiresAt: "2099-01-01T00:00:00Z",
    },
  ],
};

test("dietary rules apply before ranking branches and selecting the hero", () => {
  const excluded = menu("a", 8);
  const allowed = menu("b").map(
    (dish): DishDetail => ({
      ...dish,
      ...certified,
      dietaryClaims: [
        ...certified.dietaryClaims!,
        {
          requirement: "vegetarian",
          status: "verified",
          scope: "dish",
          sourceType: "merchant_declaration",
          sourceReference: "fixture-declaration",
          verifiedAt: "2020-01-01T00:00:00Z",
        },
      ],
      dietaryFlags: ["halal", "vegetarian"] as DishDetail["dietaryFlags"],
    }),
  );
  const venues = [makeVenue("a", "Same brand"), makeVenue("b", "Same brand")];
  const [card] = selectTopPhotoRichStalls({
    venues,
    dishesByVenueId: { a: excluded, b: allowed },
    dietaryPreferences: ["halal", "vegetarian"],
  });
  assert.equal(card?.venue.id, "b");
  allowed[0]!.dietaryClaims = certified.dietaryClaims;
  // The vegetarian flag alone must not satisfy the second requirement.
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

test("excludes ai_illustrative, placeholder, rejected, and unverified photos from Featured", () => {
  const venue = makeVenue("ai-stall", "AI Stall", {
    imageUrl: "https://cdn.example.com/ai-cover.jpg",
    mediaRightsStatus: "ai_illustrative",
  });
  const aiDishes = [1, 2, 3, 4, 5, 6].map((i) =>
    makeDish("ai-stall", i, `https://cdn.example.com/ai-${i}.jpg`, {
      mediaRightsStatus: "ai_illustrative",
    }),
  );
  assert.deepEqual(
    selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId: { "ai-stall": aiDishes } }),
    [],
  );

  // Genuine verified dishes qualify, while an ai_illustrative venue cover is ignored.
  const genuine = [1, 2, 3, 4, 5].map((i) =>
    makeDish("ai-stall", i, `https://cdn.example.com/real-${i}.jpg`, {
      mediaRightsStatus: "brand_official",
    }),
  );
  const [card] = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId: { "ai-stall": [...genuine, aiDishes[0]!] },
  });
  assert.ok(card);
  assert.equal(card.isVenueCover, false);
  assert.equal(card.photoDishCount, 5);
  assert.ok(card.heroImageUrl?.includes("/real-"));
});

test("deduplicates perceptually near-duplicate dHashes across distinct URLs", () => {
  const venue = makeVenue("phash", "Wrap Stall");
  const dishes = [
    // Hamming distance 3 (near-duplicate) -> should collapse to 1 photo
    makeDish("phash", 1, "https://cdn.example.com/wrap-ham.jpg", {
      imagePerceptualHash: "0000001807270f07",
      mediaRightsStatus: "brand_official",
    }),
    makeDish("phash", 2, "https://cdn.example.com/wrap-sausage.jpg", {
      imagePerceptualHash: "0000001c072f0707",
      mediaRightsStatus: "brand_official",
    }),
    // Distinct hashes -> each counts separately (total 4 unique, below 5!)
    makeDish("phash", 3, "https://cdn.example.com/distinct-1.jpg", {
      imagePerceptualHash: "ffff0000ffff0000",
      mediaRightsStatus: "brand_official",
    }),
    makeDish("phash", 4, "https://cdn.example.com/distinct-2.jpg", {
      imagePerceptualHash: "0f0f0f0ff0f0f0f0",
      mediaRightsStatus: "brand_official",
    }),
    makeDish("phash", 5, "https://cdn.example.com/distinct-3.jpg", {
      imagePerceptualHash: "a5a55a5aa5a55a5a",
      mediaRightsStatus: "brand_official",
    }),
  ];
  assert.deepEqual(
    selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId: { phash: dishes } }),
    [],
  );

  // Adding one more genuinely distinct hash reaches 5 and qualifies!
  dishes.push(
    makeDish("phash", 6, "https://cdn.example.com/distinct-4.jpg", {
      imagePerceptualHash: "123456789abcdef0",
      mediaRightsStatus: "brand_official",
    }),
  );
  const [card] = selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId: { phash: dishes } });
  assert.ok(card);
  assert.equal(card.photoDishCount, 5);
});

test("demotes non-heroEligible and low-quality photos behind sharp hero-eligible ones", () => {
  const venue = makeVenue("qual", "Quality Stall", { imageUrl: undefined });
  const dishes = [
    makeDish("qual", 1, "https://cdn.example.com/q1.jpg", {
      mustOrder: true,
      heroEligible: false,
      imageQualityScore: 38,
    }),
    makeDish("qual", 2, "https://cdn.example.com/q2.jpg", {
      mustOrder: false,
      heroEligible: true,
      imageQualityScore: 95,
    }),
    makeDish("qual", 3, "https://cdn.example.com/q3.jpg", {
      mustOrder: false,
      heroEligible: true,
      imageQualityScore: 80,
    }),
    makeDish("qual", 4, "https://cdn.example.com/q4.jpg", {
      mustOrder: false,
      heroEligible: true,
      imageQualityScore: 76,
    }),
    makeDish("qual", 5, "https://cdn.example.com/q5.jpg", {
      mustOrder: false,
      heroEligible: true,
      imageQualityScore: 72,
    }),
  ];
  const [card] = selectTopPhotoRichStalls({ venues: [venue], dishesByVenueId: { qual: dishes } });
  assert.ok(card);
  assert.equal(card.heroDish.id, "qual-d2");
});

test("dietary contradiction guard blocks contradictory dishes from Featured photo count", () => {
  const venue = makeVenue("contra", "Contra Stall");
  const dishes = [
    makeDish("contra", 1, "https://cdn.example.com/c1.jpg", {
      ...certified,
      name: "Crispy Pork Belly Rice",
      dietaryFlags: ["halal"],
    }),
    ...menu("contra", 4).map((d, i) => ({
      ...d,
      ...certified,
      id: `contra-ok-${i}`,
      imageUrl: `https://cdn.example.com/ok-${i}.jpg`,
      dietaryFlags: ["halal"] as DishDetail["dietaryFlags"],
    })),
  ];
  assert.deepEqual(
    selectTopPhotoRichStalls({
      venues: [venue],
      dishesByVenueId: { contra: dishes },
      dietaryPreferences: ["halal"],
    }),
    [],
  );
});

test("personalisation and rotation ranking reorder qualifying stalls without relaxing the 5-photo bar", () => {
  const spicyVenue = makeVenue("spicy-v", "Spice Stall", {
    googleRating: 4.5,
    googleReviewCount: 50,
  });
  const mildVenue = makeVenue("mild-v", "Mild Broth Stall", {
    googleRating: 4.5,
    googleReviewCount: 50,
  });
  const underFive = makeVenue("short-v", "Short Stall", {
    googleRating: 5.0,
    googleReviewCount: 500,
  });
  const spicyDishes = menu("spicy-v", 5).map((d) => ({
    ...d,
    tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 9 },
    tasteConfidence: 0.9,
  }));
  const mildDishes = menu("mild-v", 5).map((d) => ({
    ...d,
    tasteVector: { sweet: 3, spicy: 0, sour: 1, salty: 5, rich: 3, aromatic: 7 },
    tasteConfidence: 0.9,
  }));
  const shortDishes = menu("short-v", 4).map((d) => ({
    ...d,
    tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 9 },
    tasteConfidence: 0.9,
  }));
  const profile = {
    id: "u1",
    displayName: "Spice Fan",
    email: "s@example.com",
    profileVisibility: "public" as const,
    dietaryPreferences: [],
    tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 9 },
    favouriteDishIds: [],
    reviewedDishIds: [],
    stats: {
      dishesReviewed: 0,
      stallsVisited: 0,
      favouritesCount: 0,
      followersCount: 0,
      followingCount: 0,
    },
  };
  const baseRanked = selectTopPhotoRichStalls({
    venues: [mildVenue, spicyVenue, underFive],
    dishesByVenueId: { "mild-v": mildDishes, "spicy-v": spicyDishes, "short-v": shortDishes },
    profile,
  });
  assert.deepEqual(
    baseRanked.map((c) => c.id),
    ["spicy-v", "mild-v"],
  );

  // Rotating away from recently shown spicy-v promotes mild-v without admitting short-v.
  const rotated = selectTopPhotoRichStalls({
    venues: [mildVenue, spicyVenue, underFive],
    dishesByVenueId: { "mild-v": mildDishes, "spicy-v": spicyDishes, "short-v": shortDishes },
    profile,
    recentlyShownVenueIds: ["spicy-v"],
  });
  assert.deepEqual(
    rotated.map((c) => c.id),
    ["mild-v", "spicy-v"],
  );
});

test("live Featured requires known primary-photo rights and rejects strip-only heroes", () => {
  const venue = makeVenue("verified", "Verified", {
    imageUrl: "https://cdn.example.com/cover.jpg",
    mediaRightsStatus: undefined,
  });
  const photos = menu(venue.id, 5);
  const select = (items: DishDetail[]) =>
    selectTopPhotoRichStalls({
      venues: [venue],
      dishesByVenueId: { [venue.id]: items },
    });
  assert.equal(select(photos).length, 1);
  assert.deepEqual(select(photos.slice(0, 4)), []);
  assert.deepEqual(select(photos.map((d) => ({ ...d, heroEligible: false }))), []);
  assert.deepEqual(select(photos.map((d) => ({ ...d, heroEligible: undefined }))), []);
  for (const patch of [
    { mediaRightsStatus: undefined },
    { mediaRightsStatus: " " },
    { imageUrl: "" },
  ]) {
    assert.deepEqual(select([{ ...photos[0]!, ...patch }, ...photos.slice(1)]), []);
  }
});

test("perceptual diversity promotes visually distinct dHash and food family into visible strip tiles", () => {
  const venue = makeVenue("div", "Variety Stall", {
    operatingHours: "10:00 - 21:00",
  });
  const dishes: DishDetail[] = [
    makeDish("div", 1, "https://cdn.example.com/div-hero.jpg", {
      foodTypeTag: "chicken rice",
      imageQualityScore: 95,
      imagePerceptualHash: "0000000000000000",
    }),
    makeDish("div", 2, "https://cdn.example.com/div-similar.jpg", {
      foodTypeTag: "chicken rice",
      imageQualityScore: 90,
      imagePerceptualHash: "000000000000ffff",
    }),
    makeDish("div", 3, "https://cdn.example.com/div-laksa.jpg", {
      foodTypeTag: "laksa",
      imageQualityScore: 85,
      imagePerceptualHash: "ffffffff00000000",
    }),
    makeDish("div", 4, "https://cdn.example.com/div-satay.jpg", {
      foodTypeTag: "satay",
      imageQualityScore: 82,
      imagePerceptualHash: "0f0f0f0f0f0f0f0f",
    }),
    makeDish("div", 5, "https://cdn.example.com/div-rojak.jpg", {
      foodTypeTag: "rojak",
      imageQualityScore: 80,
      imagePerceptualHash: "f0f0f0f0f0f0f0f0",
    }),
  ];
  const [card] = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId: { div: dishes },
    now: new Date("2026-12-25T12:00:00+08:00"),
  });
  assert.ok(card);
  assert.equal(card.heroDish.id, "div-d1");
  assert.notEqual(card.stripDishes[0]?.id, "div-d2");
  assert.deepEqual(
    card.stripDishes.slice(0, 3).map((d) => d.foodTypeTag),
    ["laksa", "satay", "rojak"],
  );
  assert.equal(card.isVerifiedClosed, false);
});

test("isVerifiedClosed is true only when verified operating hours prove the stall is closed", () => {
  const closedVenue = makeVenue("closed-v", "Early Bird Stall", {
    operatingHours: "07:00 - 14:00",
  });
  const unknownVenue = makeVenue("unknown-v", "Mystery Hours Stall", {
    operatingHours: "",
  });
  const [closedCard, unknownCard] = selectTopPhotoRichStalls({
    venues: [closedVenue, unknownVenue],
    dishesByVenueId: {
      "closed-v": menu("closed-v", 6),
      "unknown-v": menu("unknown-v", 5),
    },
    onlyOpen: false,
    now: new Date("2026-12-25T20:00:00+08:00"),
  });
  assert.equal(closedCard?.isVerifiedClosed, true);
  assert.equal(unknownCard?.isVerifiedClosed, false);
});

test("B6: Bayesian rating shrinks low-volume ratings, diversifies cuisines, boosts open stalls, and limits mega-chain dominance", () => {
  // Low-review 5.0 shrinks below high-review 4.7.
  assert.ok(bayesianStallRating(4.7, 500) > bayesianStallRating(5.0, 2));

  const venues = [
    makeVenue("chain-1", "McDonald's Pioneer", {
      cuisineTags: ["Western"],
      googleRating: 4.4,
      googleReviewCount: 300,
      operatingHours: "00:00-24:00",
    }),
    makeVenue("chain-2", "KFC Jurong", {
      cuisineTags: ["Western"],
      googleRating: 4.4,
      googleReviewCount: 280,
      operatingHours: "00:00-24:00",
    }),
    makeVenue("hawker-1", "Ah Seng Laksa", {
      cuisineTags: ["Local"],
      googleRating: 4.5,
      googleReviewCount: 150,
      operatingHours: "00:00-24:00",
    }),
    makeVenue("hawker-2", "Raju Prata House", {
      cuisineTags: ["Indian"],
      googleRating: 4.5,
      googleReviewCount: 140,
      operatingHours: "00:00-24:00",
    }),
    makeVenue("closed-hawker", "Closed Stall", {
      cuisineTags: ["Chinese"],
      googleRating: 4.6,
      googleReviewCount: 200,
      operatingHours: "07:00-11:00",
    }),
  ];
  const dishesByVenueId: Record<string, DishDetail[]> = {};
  for (const v of venues) dishesByVenueId[v.id] = menu(v.id, 6);

  const ranked = selectTopPhotoRichStalls({
    venues,
    dishesByVenueId,
    limit: 5,
    onlyOpen: false,
    recentlyShownVenueIds: [],
    now: new Date("2026-12-27T12:30:00+08:00"),
  });
  assert.equal(ranked.length, 5);
  // Independent open hawkers lead ahead of mega-chains and closed stalls.
  assert.ok(
    ranked[0]!.id === "hawker-1" || ranked[0]!.id === "hawker-2",
    `expected independent open hawker first, got ${ranked[0]!.id}`,
  );
  assert.equal(
    ranked[ranked.length - 1]!.id,
    "closed-hawker",
    "closed stall demoted behind open stalls",
  );
  // No consecutive identical primary cuisines in the top 2.
  assert.notEqual(ranked[0]!.venue.cuisineTags?.[0], ranked[1]!.venue.cuisineTags?.[0]);
});

test("Gate 8 canonicalFeaturedBrandKey collapses Imperial Treasure, prefixed Tenderbest, and Swee Heng variants", () => {
  assert.equal(
    new Set(
      [
        "Imperial Treasure Huaiyang Cuisine",
        "Imperial Treasure Super Peking Duck",
        "Imperial Treasure Steamboat Restaurant",
      ].map(canonicalFeaturedBrandKey),
    ).size,
    1,
  );
  assert.equal(
    new Set(
      [
        "HCS108TB Tenderbest - 108 Ang Mo Kio - Kedai Kopi Pte Ltd",
        "HCS12TB Tenderbest - 12 Haig Road - Kedai Kopi Pte Ltd",
        "TB_827 Tenderbest - Tampines Street 81",
      ].map(canonicalFeaturedBrandKey),
    ).size,
    1,
  );
  assert.equal(
    new Set(
      [
        "Swee Heng",
        "Swee Heng 1989 Classic",
        "Crolo by Swee Heng",
        "Toast & Roll by Swee Heng Tampines MRT Station",
      ].map(canonicalFeaturedBrandKey),
    ).size,
    1,
  );
  assert.equal(canonicalFeaturedBrandKey("Omoté @ Thomson Flagship (Pickup)"), "omote");
  assert.equal(
    canonicalFeaturedBrandKey("Lai Huat Signatues @ Bedok"),
    canonicalFeaturedBrandKey("Lai Huat Signatures @ Bulim"),
  );
});

test("Featured counts R2 objects once, keeps external IDs and rejects illustrative URLs", () => {
  const venue = makeVenue("v1", "One Photo Stall");
  const select = (urls: string[]) =>
    selectTopPhotoRichStalls({
      venues: [venue],
      dishesByVenueId: new Map([[venue.id, urls.map((url, i) => makeDish(venue.id, i, url))]]),
    });
  const base = "https://media.usehungry.com/food/image.jpg";
  assert.equal(
    select(["", "?v=2", "?utm_source=grab", "?auto=format", "?dpr=2"].map((q) => base + q)).length,
    0,
  );
  const external = [1, 2, 3, 4, 5].map((i) => "https://cdn.example.com/image?id=" + i);
  assert.equal(select(external).length, 1);
  assert.equal(
    select([...external.slice(1), "https://media.usehungry.com/catalog/dish-assets/foo.jpg"])
      .length,
    0,
  );
  const item = select([...external, base])[0]!;
  assert.equal(remainingFeaturedPhotos(item, new Set([base + "?token=expired"])).length, 5);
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
    allowLegacyMockMedia: true,
  });
  assert.equal(item?.locationLabel, "#01-01, Pioneer Mall");
});

test("same-brand outlets pick the closest outlet even when a farther Clementi outlet has more photos", () => {
  const clementi = makeVenue("clementi", "Mr Bean (Clementi Mall)", {
    distanceMeters: 3800,
    buildingName: "The Clementi Mall",
  });
  const jurong = makeVenue("jurong", "Mr Bean (Jurong Point)", {
    distanceMeters: 280,
    buildingName: "Jurong Point",
  });
  const result = selectTopPhotoRichStalls({
    venues: [clementi, jurong],
    dishesByVenueId: {
      clementi: menu("clementi", 8),
      jurong: menu("jurong", 5),
    },
    allowLegacyMockMedia: true,
  });
  assert.equal(result.length, 1);
  assert.equal(result[0]?.id, "jurong");

  const clementiLogo = makeVenue("clem-logo", "Mr Bean Clementi", {
    distanceMeters: 3800,
    logoUrl: "https://cdn.example.com/storage/v1/object/public/logos/mrbean.png",
  });
  const pioneerLogo = makeVenue("pio-logo", "Mr Bean Pioneer", {
    distanceMeters: 210,
    logoUrl: "https://cdn.example.com/storage/v1/object/public/logos/mrbean.png",
  });
  const logoResult = selectTopPhotoRichStalls({
    venues: [clementiLogo, pioneerLogo],
    dishesByVenueId: {
      "clem-logo": menu("clem-logo", 9),
      "pio-logo": menu("pio-logo", 5),
    },
    allowLegacyMockMedia: true,
  });
  assert.equal(logoResult.length, 1);
  assert.equal(logoResult[0]?.id, "pio-logo");
});

test("distinct brands rank closest stalls ahead of farther Clementi stalls", () => {
  const clementi = makeVenue("far", "Clementi Fishball", { distanceMeters: 4200 });
  const nearby = makeVenue("near", "Pioneer Chicken Rice", { distanceMeters: 300 });
  const result = selectTopPhotoRichStalls({
    venues: [clementi, nearby],
    dishesByVenueId: {
      far: menu("far", 10),
      near: menu("near", 5),
    },
    allowLegacyMockMedia: true,
  });
  assert.deepEqual(
    result.map((item) => item.id),
    ["near", "far"],
  );
});

test("closed stalls and stalls with missing hours are excluded by default", () => {
  const noonSgt = new Date("2026-10-20T04:00:00Z");
  const open = makeVenue("open", "Open Stall", { operatingHours: "Daily 10am-9pm" });
  const closed = makeVenue("closed", "Closed Stall", { operatingHours: "Daily 5pm-9pm" });
  const missing = makeVenue("missing", "Unknown Hours Stall", { operatingHours: "" });
  const dishesByVenueId = {
    open: menu("open"),
    closed: menu("closed"),
    missing: menu("missing"),
  };

  const defaultResult = selectTopPhotoRichStalls({
    venues: [open, closed, missing],
    dishesByVenueId,
    allowLegacyMockMedia: true,
    now: noonSgt,
  });
  assert.deepEqual(
    defaultResult.map((item) => item.id),
    ["open"],
  );

  const unfilteredResult = selectTopPhotoRichStalls({
    venues: [open, closed, missing],
    dishesByVenueId,
    allowLegacyMockMedia: true,
    onlyOpen: false,
    now: noonSgt,
  });
  assert.equal(unfilteredResult.length, 3);
});

test("computeStallPersonalScore honours 30/20/15/10/10/10/5 weights and engagement", () => {
  const spicyDish = makeDish("sp", 1, "https://cdn.example.com/sp-1.jpg", {
    name: "Mala Xiang Guo",
    price: 7,
    tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
    tasteConfidence: 0.9,
  });
  const baseVenue = makeVenue("sp", "Szechuan Corner", { distanceMeters: 500 });
  const baseItem = {
    id: "sp",
    venue: baseVenue,
    heroImageUrl: spicyDish.imageUrl ?? null,
    heroDish: spicyDish,
    stripDishes: [2, 3, 4, 5].map((n) =>
      makeDish("sp", n, `https://cdn.example.com/sp-${n}.jpg`, {
        name: `Dish ${n}`,
        price: 7,
        tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
        tasteConfidence: 0.9,
      }),
    ),
    photoDishCount: 5,
    rating: 4.5,
    reviewCount: 100,
    locationLabel: "Hawker #01-01 · 500 m",
    kickerLabel: "Chinese",
    averageQualityScore: 80,
    isVerifiedClosed: false,
    isVerifiedOpen: true,
  };

  const spicyProfile = {
    id: "u-spicy",
    displayName: "Spicy Fan",
    email: "spicy@example.com",
    avatarUrl: "",
    profileVisibility: "public" as const,
    dietaryPreferences: [],
    tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
    favouriteDishIds: [],
    reviewedDishIds: [],
    maxDishBudget: 8,
    stats: {
      dishesReviewed: 0,
      stallsVisited: 0,
      favouritesCount: 0,
      followersCount: 0,
      followingCount: 0,
    },
  };

  const baseScore = computeStallPersonalScore(baseItem, spicyProfile);
  // 5% engagement via engagedVenueIds
  const engagedScore = computeStallPersonalScore(
    baseItem,
    spicyProfile,
    undefined,
    undefined,
    new Set(["sp"]),
  );
  assert.ok(Math.abs(engagedScore - baseScore - 0.05) < 1e-6);

  // 5% engagement via favouriteDishIds
  const favScore = computeStallPersonalScore(baseItem, {
    ...spicyProfile,
    favouriteDishIds: ["sp-d1"],
  });
  assert.ok(Math.abs(favScore - baseScore - 0.05) < 1e-6);

  // 20% image quality: +20 score points = +0.2 * 0.2 = +0.04
  const highQualityScore = computeStallPersonalScore(
    { ...baseItem, averageQualityScore: 100 },
    spicyProfile,
  );
  assert.ok(Math.abs(highQualityScore - baseScore - 0.04) < 1e-6);

  // 15% distance: 0m vs 5000m (500m -> 0.9, 2500m -> 0.5 => delta -0.4 * 0.15 = -0.06)
  const farScore = computeStallPersonalScore(
    { ...baseItem, resolvedDistanceMeters: 2500 },
    spicyProfile,
  );
  assert.ok(Math.abs(baseScore - farScore - 0.06) < 1e-6);

  // 10% budget: all dishes over budget -> -0.10
  const overBudgetScore = computeStallPersonalScore(baseItem, {
    ...spicyProfile,
    maxDishBudget: 5,
  });
  assert.ok(Math.abs(baseScore - overBudgetScore - 0.1) < 1e-6);

  // 10% discovery/variety & 30% taste compatibility confirmed against mild user
  const mildProfile = {
    ...spicyProfile,
    tasteVector: { sweet: 4, spicy: 1, sour: 2, salty: 4, rich: 3, aromatic: 5 },
  };
  const mildScore = computeStallPersonalScore(baseItem, mildProfile);
  assert.ok(baseScore > mildScore);
});

test("selectTopPhotoRichStalls sets isVerifiedOpen accurately and personalises ordering across profiles", () => {
  const noonSgt = new Date("2026-12-31T12:00:00+08:00");
  const spicyVenue = makeVenue("spicy", "Fiery Mala House", {
    operatingHours: "Mon-Sun 08:00-22:00",
    distanceMeters: 400,
    googleRating: 4.6,
    googleReviewCount: 80,
  });
  const mildVenue = makeVenue("mild", "Clear Fish Soup Stall", {
    operatingHours: "Mon-Sun 08:00-22:00",
    distanceMeters: 400,
    googleRating: 4.6,
    googleReviewCount: 80,
  });
  const unknownHoursVenue = makeVenue("unknown", "Mystery Hours Kitchen", {
    operatingHours: "",
    openingSchedule: undefined,
    closureNotice: undefined,
    distanceMeters: 400,
    googleRating: 4.6,
    googleReviewCount: 80,
  });

  const makeMenu = (venueId: string, namePrefix: string, vec: TasteVector, price: number) =>
    [1, 2, 3, 4, 5].map((i) =>
      makeDish(venueId, i, `https://cdn.example.com/${venueId}-${i}.jpg`, {
        name: `${namePrefix} ${i}`,
        price,
        tasteVector: vec,
        tasteConfidence: 0.9,
      }),
    );

  const dishesByVenueId = {
    spicy: makeMenu(
      "spicy",
      "Mala Bowl",
      { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
      9,
    ),
    mild: makeMenu(
      "mild",
      "Fish Soup",
      { sweet: 4, spicy: 1, sour: 2, salty: 4, rich: 3, aromatic: 5 },
      5,
    ),
    unknown: makeMenu("unknown", "Set Meal", NEUTRAL, 6),
  };

  const baseProfile = {
    id: "u1",
    displayName: "U1",
    email: "u1@example.com",
    avatarUrl: "",
    profileVisibility: "public" as const,
    dietaryPreferences: [],
    favouriteDishIds: [],
    reviewedDishIds: [],
    stats: {
      dishesReviewed: 0,
      stallsVisited: 0,
      favouritesCount: 0,
      followersCount: 0,
      followingCount: 0,
    },
  };

  const allUnfiltered = selectTopPhotoRichStalls({
    venues: [spicyVenue, mildVenue, unknownHoursVenue],
    dishesByVenueId,
    allowLegacyMockMedia: true,
    onlyOpen: false,
    now: noonSgt,
  });
  const byId = new Map(allUnfiltered.map((item) => [item.id, item]));
  assert.equal(byId.get("spicy")?.isVerifiedOpen, true);
  assert.equal(byId.get("spicy")?.isVerifiedClosed, false);
  assert.equal(byId.get("unknown")?.isVerifiedOpen, false);
  assert.equal(byId.get("unknown")?.isVerifiedClosed, false);

  const spicyOrdered = selectTopPhotoRichStalls({
    venues: [spicyVenue, mildVenue],
    dishesByVenueId,
    allowLegacyMockMedia: true,
    profile: {
      ...baseProfile,
      tasteVector: { sweet: 2, spicy: 9, sour: 3, salty: 7, rich: 8, aromatic: 8 },
      maxDishBudget: 12,
    },
    now: noonSgt,
  });
  const mildBudgetOrdered = selectTopPhotoRichStalls({
    venues: [spicyVenue, mildVenue],
    dishesByVenueId,
    allowLegacyMockMedia: true,
    profile: {
      ...baseProfile,
      tasteVector: { sweet: 4, spicy: 1, sour: 2, salty: 4, rich: 3, aromatic: 5 },
      maxDishBudget: 6,
    },
    now: noonSgt,
  });
  assert.equal(spicyOrdered[0]?.id, "spicy");
  assert.equal(mildBudgetOrdered[0]?.id, "mild");
});
