import assert from "node:assert/strict";
import test from "node:test";

import { parseSearchDeepLinkQuery } from "@/app/navigation/linking";
import { sanitizeSearchQuery } from "@/lib/security/inputSanitization";
import type { CatalogRawDishCard, CatalogRawVenueCard } from "@/lib/services/catalog";
import {
  buildBrowseRequest,
  buildSearchShareUrl,
  cardAccessibilityLabel,
  cardSubtitle,
  describeMatchCount,
  describeMoodResults,
  describeResultsSummary,
  effectiveSort,
  effectiveSortLabel,
  isTooShortQuery,
  looksLikeMoodQuery,
  mergeStallOutlets,
  moodIntentIsUseful,
  normalizeQuery,
  parseFilterIds,
  ratingPillText,
  stallCardDetail,
  stallCardImage,
  toggleFilterId,
  type StallRow,
} from "./browseGrid";

const coordinate = { latitude: 1.28, longitude: 103.85 };

function stall(id: string, name: string, buildingId: string): CatalogRawVenueCard {
  return {
    id,
    buildingId,
    name,
    buildingName: `Building ${buildingId}`,
    menuCount: 3,
    verificationStatus: "raw",
    menuRightsStatus: "unverified",
    mediaRightsStatus: "unverified",
  };
}

const stallRow = (row: StallRow) => row;

function dish(overrides: Partial<CatalogRawDishCard> = {}): CatalogRawDishCard {
  return {
    id: "d1",
    venueId: "v1",
    buildingId: "b1",
    name: "Laksa",
    venueName: "Sungei Road Laksa",
    buildingName: "Bugis Hawker Centre",
    price: 5,
    distanceMeters: 450,
    rating: 4.5,
    reviewCount: 120,
    cuisineTags: [],
    dietaryFlags: [],
    sectionTags: [],
    verificationStatus: "raw",
    menuRightsStatus: "unverified",
    mediaRightsStatus: "unverified",
    ...overrides,
  };
}

test("filter chips combine, toggle off and clear with All (search-M3)", () => {
  assert.deepEqual(parseFilterIds("Halal,rice"), ["Halal", "Rice"]);
  let selected = toggleFilterId([], "Halal");
  selected = toggleFilterId(selected, "Under S$6");
  assert.deepEqual(selected, ["Halal", "Under S$6"]);
  assert.deepEqual(toggleFilterId(selected, "Halal"), ["Under S$6"]);
  assert.deepEqual(toggleFilterId(selected, "All"), []);
  assert.deepEqual(toggleFilterId(selected, "Spicy"), selected, "unknown ids change nothing");
});

test("only real chips are accepted from links; Local and Spicy fall away (search-L5)", () => {
  assert.deepEqual(parseFilterIds("Local"), []);
  assert.deepEqual(parseFilterIds("Spicy,Noodles"), ["Noodles"]);
  assert.deepEqual(parseSearchDeepLinkQuery("search?filter=Under%20S%246&mode=stalls"), {
    initialFilter: "Under S$6",
    browseMode: "stalls",
  });
  assert.deepEqual(parseSearchDeepLinkQuery("search?filter=Halal,Rice"), {
    initialFilter: "Halal,Rice",
  });
  assert.deepEqual(parseSearchDeepLinkQuery("search?filter=Local"), {});
});

test("a share link round-trips through the link parser (search-L5)", () => {
  const url = buildSearchShareUrl({
    query: "chicken rice",
    filters: ["Halal", "Under S$6"],
    mode: "stalls",
  });
  assert.match(url, /^https:\/\/usehungry\.com\/search\?/);
  const parsed = parseSearchDeepLinkQuery(url.slice(url.indexOf("search")));
  assert.deepEqual(parsed, {
    initialQuery: "chicken rice",
    initialFilter: "Halal,Under S$6",
    browseMode: "stalls",
  });
});

test("the request maps chips to RPC filters; Noodles and Rice use food keywords (search-M11)", () => {
  const request = buildBrowseRequest({
    query: "",
    filters: ["Halal", "Under S$6", "Japanese", "Noodles", "Rice"],
    sort: "relevance",
    coordinate,
  });
  assert.deepEqual(request.dietaryFlags, ["halal"]);
  assert.deepEqual(request.cuisineTags, ["japanese"]);
  assert.equal(request.maxPrice, 6);
  assert.ok(request.foodKeywords?.includes("noodle"));
  assert.ok(request.foodKeywords?.includes("rice"));
  assert.equal(request.radiusMeters, 3_000, "browsing without text is radius-bound");
  assert.equal(request.sort, "nearby", "best match needs text, so it falls back to nearest");
  assert.equal(request.query, undefined);
});

test("typed filters add dietary flags and a price cap to the chips; the lower cap wins (SR4-2)", () => {
  const parsedOnly = buildBrowseRequest({
    query: "laksa",
    filters: [],
    sort: "relevance",
    coordinate,
    parsed: { dietary: ["halal", "pork_free"], maxPrice: 5 },
  });
  assert.deepEqual(parsedOnly.dietaryFlags, ["halal", "pork_free"]);
  assert.equal(parsedOnly.maxPrice, 5);
  // Halal typed and chosen is one flag, and the Under S$6 chip does not raise a typed S$5 cap.
  const both = buildBrowseRequest({
    query: "laksa",
    filters: ["Halal", "Under S$6"],
    sort: "relevance",
    coordinate,
    parsed: { dietary: ["halal"], maxPrice: 5 },
  });
  assert.deepEqual(both.dietaryFlags, ["halal"]);
  assert.equal(both.maxPrice, 5);
  const raised = buildBrowseRequest({
    query: "laksa",
    filters: ["Under S$6"],
    sort: "relevance",
    coordinate,
    parsed: { dietary: [], maxPrice: 9 },
  });
  assert.equal(raised.maxPrice, 6);
  // Filters alone (the whole query was "halal") still browse near the user.
  const filtersOnly = buildBrowseRequest({
    query: "",
    filters: [],
    sort: "relevance",
    coordinate,
    parsed: { dietary: ["halal"] },
  });
  assert.equal(filtersOnly.query, undefined);
  assert.equal(filtersOnly.radiusMeters, 3_000);
});

test("typed text searches everywhere, keeps the release only for next pages (search-M1)", () => {
  const first = buildBrowseRequest({
    query: "laksa",
    filters: [],
    sort: "relevance",
    coordinate,
    releaseId: "rel-1",
  });
  assert.equal(first.radiusMeters, undefined);
  assert.equal(first.sort, "relevance");
  assert.equal(first.releaseId, undefined);
  const next = buildBrowseRequest({
    query: "laksa",
    filters: [],
    sort: "price",
    coordinate,
    cursor: "abc",
    releaseId: "rel-1",
  });
  assert.equal(next.releaseId, "rel-1");
  assert.equal(next.sort, "price");
  assert.equal(effectiveSort("quality", false), "quality");
});

test("one-character queries are not searched and long ones are capped (search-M1, L2)", () => {
  assert.equal(isTooShortQuery("r"), true);
  assert.equal(isTooShortQuery(""), false);
  assert.equal(isTooShortQuery("ri"), false);
  assert.equal(normalizeQuery("x".repeat(200)).length, 80);
  assert.equal(normalizeQuery("  chicken   rice  "), "chicken rice");
});

test("the search sanitiser keeps real words and only drops markup (search-L1)", () => {
  assert.equal(sanitizeSearchQuery("Union Farm Chicken Rice"), "Union Farm Chicken Rice");
  assert.equal(sanitizeSearchQuery("select update exec"), "select update exec");
  assert.equal(sanitizeSearchQuery("Ah <b>Seng</b> Laksa"), "Ah Seng Laksa");
  assert.equal(sanitizeSearchQuery("<script>alert(1)</script>mee"), "alert(1)mee");
  assert.equal(sanitizeSearchQuery("a".repeat(300), 80).length, 80);
});

test("same-name stalls in other buildings stay separate cards (SEARCH-2)", () => {
  const merged = mergeStallOutlets([
    stall("v1", "Chicken Rice", "maxwell"),
    stall("v2", "Chicken Rice", "tiong-bahru"),
    stall("v3", "Drinks Stall", "maxwell"),
    stall("v4", "Drinks Stall", "maxwell"),
    stall("v5", "Chicken Rice (Halal)", "amoy"),
  ]);
  assert.deepEqual(
    merged.map((row) => [row.id, row.extraOutlets]),
    [
      ["v1", 0],
      ["v2", 0],
      ["v3", 0],
      ["v4", 0],
      ["v5", 0],
    ],
  );
});

test("a row repeated across pages merges into one card; a shared logo counts outlets (SEARCH-2)", () => {
  assert.deepEqual(
    mergeStallOutlets([stall("v1", "Ya Kun", "b1"), stall("v1", "Ya Kun", "b1")]).map((row) => [
      row.id,
      row.extraOutlets,
    ]),
    [["v1", 0]],
  );
  const logo = "https://project.supabase.co/storage/v1/object/public/logos/ya-kun.png";
  assert.deepEqual(
    mergeStallOutlets([
      { ...stall("v1", "Ya Kun (Bugis)", "b1"), logoUrl: logo },
      { ...stall("v2", "Ya Kun Raffles", "b2"), logoUrl: logo },
    ]).map((row) => [row.id, row.extraOutlets]),
    [["v1", 1]],
  );
});

test("dish cards read out stall, hawker centre, price, rating and distance (search-M5, M6)", () => {
  const card = dish();
  assert.equal(
    cardAccessibilityLabel("dishes", card),
    "Laksa, Sungei Road Laksa, Bugis Hawker Centre, S$5.00, 4.5 from 120 reviews, 450 m",
  );
  assert.equal(cardSubtitle("dishes", card), "Sungei Road Laksa · Bugis Hawker Centre");
  assert.equal(cardSubtitle("dishes", dish({ buildingName: undefined })), "Sungei Road Laksa");
  assert.equal(ratingPillText(4.5, 120), "4.5 (120)");
  assert.equal(ratingPillText(0, 0), undefined, "no rating, no pill");
  assert.equal(ratingPillText(4, 0), undefined, "a rating without reviews is not shown");
  assert.equal(
    cardAccessibilityLabel("stalls", stallRow({ ...stall("1", "Ya Kun", "b1"), extraOutlets: 1 })),
    "Ya Kun, Building b1, 3 dishes, 1 more outlet",
  );
  // SEARCH-10: a stall with a rated top dish reads it out.
  assert.equal(
    cardAccessibilityLabel(
      "stalls",
      stallRow({
        ...stall("1", "Ya Kun", "b1"),
        qualityRating: 4.4,
        qualityReviewCount: 30,
        extraOutlets: 0,
      }),
    ),
    "Ya Kun, Building b1, top dish 4.4 from 30 reviews, 3 dishes",
  );
});

test("the result count line is capped at 100 (search-M3)", () => {
  assert.equal(describeMatchCount(0, "dishes"), "No dishes");
  assert.equal(describeMatchCount(1, "stalls"), "1 stall");
  assert.equal(describeMatchCount(24, "dishes"), "24 dishes");
  assert.equal(describeMatchCount(100, "stalls"), "100+ stalls");
});

test("the sort control names the order the results are really in (SEARCH-X8)", () => {
  assert.equal(effectiveSortLabel("relevance", true), "Top results");
  assert.equal(effectiveSortLabel("relevance", false), "Nearest");
  assert.equal(effectiveSortLabel("relevance", false, true), "Top rated");
  assert.equal(effectiveSortLabel("price", false), "Price: low to high");
});

test("picked food types join the Noodles and Rice keywords (SR4-24)", () => {
  const base = { query: "", sort: "relevance" as const, coordinate };
  assert.deepEqual(buildBrowseRequest({ ...base, filters: [] }).foodKeywords, []);
  const request = buildBrowseRequest({
    ...base,
    filters: ["Noodles"],
    foodTypes: ["Laksa", "Chicken Rice"],
  });
  assert.ok(request.foodKeywords?.includes("Laksa"));
  assert.ok(request.foodKeywords?.includes("Chicken Rice"));
  assert.ok((request.foodKeywords?.length ?? 0) > 2, "the Noodles keywords are still there");
});

test("the summary names the place instead of a radius (SEARCH-X2, SEARCH-12)", () => {
  const base = { count: 24, mode: "stalls" as const, hasQuery: false, widened: false };
  assert.equal(describeResultsSummary(base), "24 stalls within 3 km");
  assert.equal(describeResultsSummary({ ...base, widened: true }), "24 stalls in Singapore");
  assert.equal(
    describeResultsSummary({ ...base, fromCentre: true }),
    "24 stalls near central Singapore",
  );
  assert.equal(
    describeResultsSummary({ ...base, placeName: "Maxwell Food Centre" }),
    "24 stalls at Maxwell Food Centre",
  );
  assert.equal(describeResultsSummary({ ...base, hasQuery: true }), "24 stalls");
  // Open now counts the open ones, not every match; "+" while pages are left to check.
  assert.equal(
    describeResultsSummary({ ...base, openNow: { count: 3, more: true } }),
    "3+ stalls open now within 3 km",
  );
  assert.equal(
    describeResultsSummary({ ...base, openNow: { count: 1, more: false } }),
    "1 stall open now within 3 km",
  );
  // The summary echoes the typed text (SR4-25).
  assert.equal(
    describeResultsSummary({ ...base, hasQuery: true, query: "laksa" }),
    "24 stalls for “laksa”",
  );
  assert.equal(
    describeResultsSummary({
      ...base,
      count: 1,
      mode: "dishes",
      hasQuery: true,
      query: "laksa",
      placeName: "Maxwell Food Centre",
    }),
    "1 dish for “laksa” at Maxwell Food Centre",
  );
});

test("a share link keeps the place and the sort (SEARCH-5)", () => {
  const url = new URL(
    buildSearchShareUrl({
      query: "",
      filters: [],
      mode: "stalls",
      place: { id: "maxwell", name: "Maxwell Food Centre" },
      sort: "quality",
    }),
  );
  assert.equal(url.searchParams.get("place"), "maxwell");
  assert.equal(url.searchParams.get("placeName"), "Maxwell Food Centre");
  assert.equal(url.searchParams.get("sort"), "quality");
});

test("cards leave out what they do not know and read singular counts (search-M5)", () => {
  assert.equal(
    cardAccessibilityLabel(
      "dishes",
      dish({ buildingName: undefined, price: undefined, rating: 4, reviewCount: 1 }),
    ),
    "Laksa, Sungei Road Laksa, 4.0 from 1 review, 450 m",
  );
  assert.equal(
    cardAccessibilityLabel("dishes", dish({ distanceMeters: 2400, rating: undefined })),
    "Laksa, Sungei Road Laksa, Bugis Hawker Centre, S$5.00, 2.4 km",
  );
  assert.equal(
    cardAccessibilityLabel(
      "stalls",
      stallRow({
        ...stall("1", "Ya Kun", "b1"),
        menuCount: 1,
        extraOutlets: 2,
        distanceMeters: 80,
      }),
    ),
    "Ya Kun, Building b1, 1 dish, 2 more outlets, 80 m",
  );
  assert.equal(
    cardAccessibilityLabel(
      "stalls",
      stallRow({ ...stall("1", "Ya Kun", "b1"), menuCount: 0, extraOutlets: 0 }),
    ),
    "Ya Kun, Building b1",
  );
  const noBuilding = { ...stall("1", "Ya Kun", "b1"), buildingName: undefined };
  assert.equal(
    cardSubtitle("stalls", {
      ...noBuilding,
      representativeDish: { name: "Kaya toast" },
    } as CatalogRawVenueCard),
    "",
  );
  assert.equal(cardSubtitle("stalls", noBuilding), "");
  assert.equal(cardSubtitle("stalls", stall("1", "Ya Kun", "b1")), "Building b1");
});

test("a stall seen in a second building counts one more outlet only once", () => {
  const logo = "https://project.supabase.co/storage/v1/object/public/logos/ya-kun.png";
  const rows = mergeStallOutlets([
    { ...stall("v1", "Ya Kun", "b1"), logoUrl: logo },
    { ...stall("v2", "Ya Kun", "b2"), logoUrl: logo },
    { ...stall("v3", "Ya Kun", "b2"), logoUrl: logo },
    { ...stall("v4", "Ya Kun", "b1"), logoUrl: logo },
  ]);
  assert.deepEqual(
    rows.map((row) => [row.id, row.extraOutlets]),
    [["v1", 1]],
  );
});

test("stallCardDetail shows the typical price of the mains and omits any matched menu item", () => {
  const matched = {
    ...stall("v1", "Laksa House", "b1"),
    mainPrice: 5,
    matchedDish: {
      id: "d1",
      name: "Signature Laksa",
      price: 6,
      verificationStatus: "raw" as const,
    },
  };
  assert.equal(stallCardDetail(matched), "Mains around S$5.00");
  assert.equal(stallCardDetail({ ...matched, mainPrice: undefined }), undefined);
  assert.equal(stallCardDetail({ ...matched, matchedDish: undefined }), "Mains around S$5.00");
  assert.equal(stallCardDetail(stall("v2", "Plain", "b1")), undefined);
});

test("stallCardImage prefers the stall logo, then the stall photo, then the matched dish, then the top dish", () => {
  const dish = (imageUrl?: string) => ({
    id: "d1",
    name: "Laksa",
    imageUrl,
    verificationStatus: "raw" as const,
  });
  const base = stall("v1", "Laksa House", "b1");
  assert.equal(
    stallCardImage({
      ...base,
      logoUrl: "https://x/logo.png",
      imageUrl: "https://x/stall.jpg",
      matchedDish: dish("https://x/matched.jpg"),
      representativeDish: dish("https://x/top.jpg"),
    }),
    "https://x/logo.png",
  );
  assert.equal(
    stallCardImage({
      ...base,
      imageUrl: "https://x/stall.jpg",
      matchedDish: dish("https://x/matched.jpg"),
      representativeDish: dish("https://x/top.jpg"),
    }),
    "https://x/stall.jpg",
  );
  assert.equal(
    stallCardImage({
      ...base,
      matchedDish: dish("https://x/matched.jpg"),
      representativeDish: dish("https://x/top.jpg"),
    }),
    "https://x/matched.jpg",
  );
  assert.equal(
    stallCardImage({ ...base, representativeDish: dish("https://x/top.jpg") }),
    "https://x/top.jpg",
  );
  assert.equal(stallCardImage(base), undefined);
});

test("a stall card's screen reader label omits its matched dish and includes its main price", () => {
  const label = cardAccessibilityLabel("stalls", {
    ...stall("v1", "Laksa House", "b1"),
    mainPrice: 5,
    matchedDish: { id: "d1", name: "Signature Laksa", price: 6, verificationStatus: "raw" },
  });
  assert.doesNotMatch(label, /Signature Laksa/);
  assert.match(label, /Mains around S\$5\.00/);
});

test("stalls that share a logo file merge into one card with an outlet count", () => {
  const logo = "https://project.supabase.co/storage/v1/object/public/brand-logos/yakun.png";
  const rows = mergeStallOutlets([
    { ...stall("v1", "Ya Kun Kaya Toast", "b1"), logoUrl: logo },
    { ...stall("v2", "Ya Kun Kaya Toast", "b2"), logoUrl: logo },
    stall("v3", "Ya Kun Kaya Toast", "b3"),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.extraOutlets, 1);
});

const SOUPY = {
  tasteShift: { sweet: 0, spicy: -2, sour: 0, salty: 0, rich: -1, aromatic: 0 },
  maxPrice: 8,
  dietaryFlags: ["halal" as const],
  keywords: ["soup", "noodle"],
  summary: "soupy, mild, under $8",
};

test("buildBrowseRequest swaps the typed text for what mood search read out of it", () => {
  const request = buildBrowseRequest({
    query: "something soupy and mild",
    filters: [],
    sort: "relevance",
    coordinate,
    mood: SOUPY,
  });
  assert.equal(request.query, undefined, "the typed words are not searched");
  assert.deepEqual(request.foodKeywords, ["soup", "noodle"]);
  assert.deepEqual(request.dietaryFlags, ["halal"]);
  assert.equal(request.maxPrice, 8);
  assert.equal(request.sort, "nearby", "no text means nearest first");
  assert.equal(request.radiusMeters, 3_000);
});

test("buildBrowseRequest keeps the lower of a typed cap and the one mood search read", () => {
  const request = buildBrowseRequest({
    query: "cheap and soupy",
    filters: [],
    sort: "relevance",
    coordinate,
    parsed: { dietary: [], maxPrice: 5 },
    mood: SOUPY,
  });
  assert.equal(request.maxPrice, 5);
});

test("looksLikeMoodQuery needs two words, and moodIntentIsUseful needs something to filter on", () => {
  assert.equal(looksLikeMoodQuery("laksa"), false);
  assert.equal(looksLikeMoodQuery("  something soupy "), true);
  assert.equal(moodIntentIsUseful(null), false);
  assert.equal(
    moodIntentIsUseful({ ...SOUPY, keywords: [], dietaryFlags: [], maxPrice: undefined }),
    false,
  );
  assert.equal(moodIntentIsUseful({ ...SOUPY, keywords: [], dietaryFlags: [] }), true);
  assert.equal(moodIntentIsUseful(SOUPY), true);
});

test("describeMoodResults says what was understood, falling back to the dish words", () => {
  assert.match(describeMoodResults(SOUPY), /"soupy, mild, under \$8"/);
  assert.match(
    describeMoodResults({ summary: " ", keywords: ["soup", "noodle"] }),
    /"soup, noodle"/,
  );
});

test("Vegetarian and Vegan chips ask for their dish flags alongside Halal", () => {
  assert.deepEqual(parseFilterIds("Vegan,vegetarian"), ["Vegan", "Vegetarian"]);
  const request = buildBrowseRequest({
    query: "",
    filters: ["Halal", "Vegetarian", "Vegan"],
    sort: "relevance",
    coordinate,
  });
  assert.deepEqual([...(request.dietaryFlags ?? [])].sort(), ["halal", "vegan", "vegetarian"]);
});
