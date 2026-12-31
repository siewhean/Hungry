// Search home and the results grid, rendered against a stubbed catalog service.
// Run with `node scripts/test-render.mjs src/app/screens/search/search.render.test.tsx`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement, useState } from "react";
import { NavigationRouteContext } from "@react-navigation/native";
import test, { afterEach, beforeEach } from "node:test";

import { DishSearchScreen } from "@/app/screens/search/DishSearchScreen";
import { SearchResultsScreen } from "@/app/screens/search/SearchResultsScreen";
import {
  clearTrackedAnalyticsEvents,
  getTrackedAnalyticsEvents,
} from "@/lib/analytics/mockAnalytics";
import {
  EXPERIMENTS,
  resetExperimentSession,
  setExperimentFlagSource,
  type ExperimentFlagSource,
} from "@/lib/experiments/experiments";
import type {
  CatalogFirstLetterAnswer,
  CatalogFirstLetterRequest,
  CatalogPage,
  CatalogPageRequest,
  CatalogRawDishCard,
  CatalogRawVenueCard,
} from "@/lib/services/catalog";
import {
  CatalogRateLimitedError,
  CatalogReleaseExpiredError,
  CatalogUnavailableError,
} from "@/lib/services/catalog";
import { getCatalogRawService, getHungryService } from "@/lib/services/serviceProvider";
import type { MoodSearchIntent } from "@/types/domain";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { useSearchStore } from "@/store/useSearchStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const { Image } = require("expo-image") as {
  Image: { prefetch: (url: string) => Promise<boolean> };
};

type Service = ReturnType<typeof getCatalogRawService>;
let restore: (() => void) | undefined;
let restoreVenuesRead: (() => void) | undefined;

beforeEach(async () => {
  await enterScenario("user");
  clearTrackedAnalyticsEvents();
  const discovery = getHungryService().discovery;
  const originalGetVenuesByIds = discovery.getVenuesByIds;
  restoreVenuesRead = () => {
    discovery.getVenuesByIds = originalGetVenuesByIds;
  };
  discovery.getVenuesByIds = (async (ids: string[]) =>
    ids.map((id) => ({
      id,
      buildingId: "maxwell",
      name: `Stall ${id}`,
      unitNumber: "",
      floor: "",
      isOpen: true,
      topDishId: "",
      operatingHours: "Daily 24 hours",
      deliveryLinks: [],
    }))) as unknown as typeof originalGetVenuesByIds;
});

afterEach(async () => {
  await cleanup();
  restoreVenuesRead?.();
  restoreVenuesRead = undefined;
  restore?.();
  restore = undefined;
  setExperimentFlagSource(undefined);
  resetExperimentSession();
  useUIStore.setState({ allowSearchHistory: true });
});

function page<T>(items: T[]): CatalogPage<T> {
  return {
    items,
    releaseId: "release-1",
    matchCount: items.length,
    totals: { venues: items.length, dishes: items.length },
  };
}

function dishCard(id: string, overrides: Partial<CatalogRawDishCard> = {}): CatalogRawDishCard {
  return {
    id,
    venueId: `venue-${id}`,
    buildingId: "maxwell",
    name: `Dish ${id}`,
    venueName: `Stall ${id}`,
    buildingName: "Maxwell Food Centre",
    price: 5,
    rating: 4.5,
    reviewCount: 10,
    cuisineTags: [],
    dietaryFlags: [],
    sectionTags: [],
    verificationStatus: "raw",
    menuRightsStatus: "merchant_owned",
    mediaRightsStatus: "merchant_owned",
    ...overrides,
  };
}

/** Swaps catalog methods for the test; restored after each test. */
function stubCatalog(overrides: Partial<Service>) {
  const service = getCatalogRawService();
  const originals = Object.fromEntries(
    Object.keys(overrides).map((key) => [key, service[key as keyof Service]]),
  );
  Object.assign(service, overrides);
  restore = () => Object.assign(service, originals);
}

/** Sets the jsdom window width and tells react-native-web, so useWindowDimensions follows. */
function resizeWindow(width: number) {
  window.innerWidth = width;
  window.dispatchEvent(new (window as unknown as { Event: typeof Event }).Event("resize"));
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

async function renderResults(params: Record<string, unknown>): Promise<RenderResult> {
  const view = await renderScreen(SearchResultsScreen as never, { name: "SearchResults", params });
  await wait(50);
  await view.settle();
  return view;
}

test("place-scoped results name the place and offer no radius widening (SEARCH-X2)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listVenues: async (request) => {
      requests.push(request);
      return page<CatalogRawVenueCard>([]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({
    browseMode: "stalls",
    placeId: "maxwell",
    placeName: "Maxwell Food Centre",
  });
  assert.equal(requests[0]?.buildingId, "maxwell");
  assert.match(view.text(), /No stalls at Maxwell Food Centre/);
  assert.doesNotMatch(view.text(), /within 3 km/);
  assert.equal(view.findByText("Search all of Singapore"), null);
  // X8: without text inside a place the order is really "Top rated".
  assert.match(view.text(), /Top rated/);
});

test("browsing near the user still offers to widen, and with location off the summary names central Singapore", async () => {
  stubCatalog({ listDishes: async () => page<CatalogRawDishCard>([]) });
  const view = await renderResults({ browseMode: "dishes" });
  assert.match(view.text(), /No dishes near central Singapore/);
  assert.ok(view.findByText("Search all of Singapore"));
  assert.match(view.text(), /Nearest to centre/, "Best match without text is shown as Nearest");
  // SEARCH-16: the mode switch is a tablist of tabs; sort options are radios.
  const tabs = view.container.querySelectorAll('[role="tab"]');
  assert.deepEqual(
    Array.from(tabs).map((tab) => tab.textContent),
    ["Dishes", "Stalls", "Reviews"],
  );
  assert.equal(view.container.querySelectorAll('[role="radio"]').length, 4);
});

test("a signed-out grid says to sign in instead of an empty Retry (SEARCH-3)", async () => {
  useSessionStore.setState({ isAuthenticated: false });
  stubCatalog({ listDishes: async () => page([dishCard("1")]) });
  const view = await renderResults({ browseMode: "dishes" });
  assert.match(view.text(), /Sign in to search/);
  await view.press(view.findByText("Sign in"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: ["AuthStack", { screen: "Login" }],
  });
});

test("a one-letter query clears the old results (SEARCH-X3)", async () => {
  // A server without the first-letter read: the hint, as before.
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listFirstLetter: async () => null });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(300);
  assert.match(view.text(), /Dish 1/);
  const input = view.findByTestId("browse-results-search-input");
  await view.type(input, "l");
  // The first-letter read is asked first (a short pause); this server has none.
  await wait(300);
  assert.match(view.text(), /Type at least 2 letters/);
  assert.doesNotMatch(view.text(), /Dish 1/);
});

test("with filters on, an empty result offers Clear filters and no Did you mean (SEARCH-18)", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    suggest: async () => [{ kind: "food_type", label: "Laksa" }],
  });
  const view = await renderResults({
    browseMode: "dishes",
    initialQuery: "laksaa",
    initialFilter: "Halal",
  });
  await wait(400);
  assert.ok(view.findByText("Clear filters"));
  assert.equal(view.findByText(/Did you mean/), null);
});

test("without filters, an empty result offers Did you mean", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    suggest: async () => [{ kind: "food_type", label: "Laksa" }],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksaa" });
  await wait(400);
  assert.ok(view.findByText('Did you mean "Laksa"?'));
});

test("zero-result events leave out the text when search history is off (SEARCH-8)", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    suggest: async () => [],
  });
  useUIStore.setState({ allowSearchHistory: false });
  await renderResults({ browseMode: "dishes", initialQuery: "secret dish" });
  await wait(400);
  const zero = getTrackedAnalyticsEvents().find((event) => event.event === "search_zero_results");
  assert.ok(zero, "the zero-result event still fires");
  assert.equal("query" in zero.properties, false);
  assert.equal(zero.properties.query_length, "secret dish".length);
});

test("zero-result events keep the text when search history is on", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    suggest: async () => [],
  });
  await renderResults({ browseMode: "dishes", initialQuery: "laksaa" });
  await wait(400);
  const zero = getTrackedAnalyticsEvents().find((event) => event.event === "search_zero_results");
  assert.equal(zero?.properties.query, "laksaa");
  assert.ok(zero?.properties.search_id, "the zero-result event carries the search id");
});

test("an offline copy of the catalog is disclosed (SEARCH-4)", async () => {
  stubCatalog({
    listDishes: async () => ({ ...page([dishCard("1")]), releaseId: "excel-fallback-v1" }),
  });
  const view = await renderResults({ browseMode: "dishes" });
  assert.ok(view.findByTestId("search-offline-copy"));
});

test("the share button is hidden until search links resolve (SEARCH-5)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]) });
  const view = await renderResults({ browseMode: "dishes" });
  assert.match(view.text(), /Dish 1/);
  assert.equal(view.findByLabel("Share this search"), null);
});

test("stall cards show the top dish rating and keep same-name stalls apart (SEARCH-2, SEARCH-10)", async () => {
  const venue = (id: string, buildingName: string): CatalogRawVenueCard => ({
    id,
    buildingId: buildingName,
    name: "Chicken Rice",
    buildingName,
    menuCount: 3,
    qualityRating: 4.4,
    qualityReviewCount: 30,
    verificationStatus: "raw",
    menuRightsStatus: "merchant_owned",
    mediaRightsStatus: "merchant_owned",
  });
  stubCatalog({
    listVenues: async () => page([venue("v1", "Maxwell"), venue("v2", "Tiong Bahru")]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "stalls" });
  assert.match(view.text(), /Maxwell/);
  assert.match(view.text(), /Tiong Bahru/);
  assert.doesNotMatch(view.text(), /outlet/);
  assert.equal((view.text().match(/4\.4 \(30\)/g) ?? []).length, 2);
  // SEARCH-V5: the pill says it is the top dish's rating, not the stall's.
  assert.equal((view.text().match(/4\.4 \(30\)/g) ?? []).length, 2);
});

function stallCard(id: string, overrides: Partial<CatalogRawVenueCard> = {}): CatalogRawVenueCard {
  return {
    id,
    buildingId: "maxwell",
    name: `Laksa House ${id}`,
    buildingName: "Maxwell Food Centre",
    menuCount: 3,
    verificationStatus: "raw",
    menuRightsStatus: "merchant_owned",
    mediaRightsStatus: "merchant_owned",
    ...overrides,
  };
}

test("stall cards show the main price without the matched menu item, and open the stall (SR4-3, SR4-4, SR4-8, SR4-9)", async () => {
  stubCatalog({
    listVenues: async () =>
      page([
        stallCard("v1", {
          logoUrl: "https://example.com/logo.png",
          mainPrice: 5,
          matchedDish: { id: "d1", name: "Signature Laksa", price: 6, verificationStatus: "raw" },
        }),
        stallCard("v2", { mainPrice: 7.5 }),
      ]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "stalls", initialQuery: "laksa" });
  await wait(400);
  assert.doesNotMatch(view.text(), /Signature Laksa/, "menu item is not shown below stall name");
  assert.match(view.text(), /Mains around S\$5\.00/, "the typical price of the mains");
  assert.match(view.text(), /Mains around S\$7\.50/, "the typical price of the mains");
  // A stall with a logo shows it; one without falls back to its initials.
  assert.equal(view.findByLabel("Laksa House v1 stall logo unavailable"), null);
  assert.ok(view.findByLabel("Laksa House v2 stall logo unavailable"));

  await view.press(view.findByLabel(/^Laksa House v1,/));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: [
      "StallDetail",
      { venueId: "v1", prefill: { name: "Laksa House v1", locationName: "Maxwell Food Centre" } },
    ],
  });
  const opened = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_result_opened",
  );
  assert.equal(opened?.properties.mode, "stalls");
});

test("a card photo that fails to load shows the stall's initials instead (SR4-11)", async () => {
  stubCatalog({
    listDishes: async () =>
      page([
        dishCard("p1", { imageUrl: "https://example.com/broken.jpg", venueName: "Photo Stall" }),
      ]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  const image = document.querySelector('[data-stub="expo-image.Image"]') as
    | (HTMLElement & { __triggerError?: () => void })
    | null;
  assert.ok(image?.__triggerError, "the card draws its photo");
  assert.equal(view.findByLabel("Photo Stall stall logo unavailable"), null);
  await act(async () => {
    image.__triggerError?.();
  });
  assert.ok(view.findByLabel("Photo Stall stall logo unavailable"), "initials replace the photo");
  assert.equal(document.querySelector('[data-stub="expo-image.Image"]'), null);
});

test("the results header is one search row; modes, chips and the count scroll with the list (SR4-6)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
  const view = await renderResults({ browseMode: "dishes", initialFilter: "Halal" });
  await wait(400);
  const row = view.findByTestId("search-sticky-row");
  assert.ok(row, "the sticky search row");
  assert.ok(row.contains(view.findByTestId("browse-results-search-input")));
  assert.ok(row.contains(view.findByLabel("Go back")));
  const filters = view.findByLabel("Filters and sort, 1 on");
  assert.ok(filters && row.contains(filters), "Filters sits in the search row with a count badge");
  assert.equal(view.findByTestId("search-filters-badge")?.textContent, "1");
  // The mode tabs, the selected chip and the count are in the list header, not the sticky row.
  const tabs = Array.from(view.container.querySelectorAll('[role="tab"]'));
  assert.deepEqual(
    tabs.map((tab) => tab.textContent),
    ["Dishes", "Stalls", "Reviews"],
  );
  assert.ok(tabs.every((tab) => !row.contains(tab)));
  const selected = view.findByLabel("Remove Halal filter");
  assert.ok(selected && !row.contains(selected));
  assert.ok(!row.contains(view.findByLabel(/^Sort by,/)));

  // A chip picked in the sheet counts on the badge; removing a selected chip counts it down.
  await view.press(view.findByText("Rice"));
  assert.ok(view.findByLabel("Filters and sort, 2 on"));
  await view.press(view.findByLabel("Remove Halal filter"));
  assert.ok(view.findByLabel("Filters and sort, 1 on"));
  assert.equal(view.findByLabel("Remove Halal filter"), null);
});

test("the Filters sheet offers the release's common food types and sends them as keywords (SR4-24)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request: CatalogPageRequest) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
    suggest: async () => [
      { kind: "food_type", label: "Laksa" },
      { kind: "food_type", label: "Chicken Rice" },
      { kind: "stall", label: "Some Stall" },
    ],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  assert.ok(view.findByText("Food type"));
  assert.equal(view.findByText("Some Stall"), null, "only food types become chips");
  assert.equal(view.findByText("Japanese"), null, "the fixed cuisine chips are gone");
  await view.press(view.findByText("Laksa"));
  await wait(400);
  assert.ok(view.findByLabel("Filters and sort, 1 on"));
  assert.ok(view.findByLabel("Remove Laksa filter"));
  assert.ok(requests.at(-1)?.foodKeywords?.includes("Laksa"));
  assert.ok(
    getTrackedAnalyticsEvents().some(
      (event) => event.event === "search_filter_changed" && event.properties.filter === "Laksa",
    ),
  );
  await view.press(view.findByLabel("Remove Laksa filter"));
  await wait(400);
  assert.equal(view.findByLabel("Remove Laksa filter"), null);
  assert.deepEqual(requests.at(-1)?.foodKeywords, []);
});

test("a food group shows its types, and picking a type narrows the group to it", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request: CatalogPageRequest) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
    suggest: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  assert.equal(
    view.findByText("Kopi & Teh"),
    null,
    "a group's types stay hidden until it is picked",
  );
  await view.press(view.findByText("Drinks"));
  await wait(400);
  assert.ok(requests.at(-1)?.foodKeywords?.includes("Drinks"));
  await view.press(view.findByText("Kopi & Teh"));
  await wait(400);
  assert.deepEqual(requests.at(-1)?.foodKeywords, ["Kopi & Teh"]);
  assert.ok(view.findByLabel("Filters and sort, 1 on"));
});

test("Vegetarian is offered beside Halal and is reported only as a dietary choice", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request: CatalogPageRequest) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  await view.press(view.findByText("Vegetarian"));
  await wait(400);
  assert.ok(requests.at(-1)?.dietaryFlags?.includes("vegetarian"));
  assert.equal(
    getTrackedAnalyticsEvents().some(
      (event) =>
        event.event === "search_filter_changed" && event.properties.filter === "Vegetarian",
    ),
    false,
  );
});

test("no filters on: Filters has no badge and the summary echoes the query (SR4-6, SR4-25)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(400);
  const filters = view.findByLabel("Filters and sort");
  assert.ok(filters);
  assert.equal(view.findByTestId("search-filters-badge"), null);
  assert.match(view.text(), /1 dish open now for “laksa”/);
});

test("one note shows at a time and dismissing it brings up the next; location is a chip (SR5-5)", async () => {
  stubCatalog({
    listDishes: async () => ({ ...page([dishCard("1")]), releaseId: "excel-fallback-v1" }),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialFilter: "Halal" });
  await wait(400);
  // Offline copy first; the halal note waits, and there is no "+N more" row.
  assert.ok(view.findByTestId("search-offline-copy"));
  assert.doesNotMatch(view.text(), /MUIS/);
  assert.equal(view.findByText(/more$/), null);
  // The location note is one compact chip in the rail, not a line of text.
  assert.ok(view.findByTestId("search-location-chip"));
  assert.match(view.text(), /Use my location/);
  // Nothing on the page claims a distance or a radius from the diner while location is off.
  assert.match(view.text(), /1 dish open now near central Singapore/);
  assert.doesNotMatch(view.text(), /\d (km|m)\b|within 3 km/);
  await view.press(view.findByLabel("Dismiss notes"));
  assert.equal(view.findByTestId("search-offline-copy"), null);
  assert.match(view.text(), /MUIS/);
  await view.press(view.findByLabel("Dismiss notes"));
  assert.equal(view.findByLabel("Notes about these results"), null);
});

test("Dishes, Stalls and Reviews are top tabs and the parsed filters stay in the chip rail (SR5-5)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "halal laksa" });
  await wait(400);
  const chips = view.findByTestId("search-parsed-chips");
  const tablist = view.container.querySelector('[role="tablist"]');
  assert.ok(chips && tablist);
  assert.ok(!tablist.contains(chips), "filter chips are not inside the tab bar");
  const tabs = [...tablist.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
  assert.deepEqual(tabs, ["Dishes", "Stalls", "Reviews"]);
});

test("the too-short hint is a live region (SR4-29)", async () => {
  stubCatalog({
    listDishes: async () => page([dishCard("1")]),
    listPlaces: async () => [],
    listFirstLetter: async () => null,
  });
  const view = await renderResults({ browseMode: "dishes" });
  await view.type(view.findByTestId("browse-results-search-input"), "l");
  await wait(300);
  const hint = view.findByText(/Type at least 2 letters/);
  assert.ok(hint);
  assert.equal(hint.closest("[aria-live]")?.getAttribute("aria-live"), "polite");
});

function firstLetterAnswer(
  overrides: Partial<CatalogFirstLetterAnswer> = {},
): CatalogFirstLetterAnswer {
  return {
    releaseId: "release-1",
    prefix: "k",
    basis: "popular",
    dishes: [
      dishCard("kopi", { name: "Kopi O", venueName: "Kopi Corner" }),
      dishCard("kway", { name: "Kway Chap", venueName: "Ah Seng" }),
      dishCard("kampong", { name: "Kampong Fried Rice", venueName: "Uncle Lim" }),
    ],
    stalls: [stallCard("k1", { name: "Kopi Corner" })],
    ...overrides,
  };
}

test("one letter fills the grid with the dishes that start with it, meals first, and says so", async () => {
  const asked: CatalogFirstLetterRequest[] = [];
  stubCatalog({
    listDishes: async () => page([dishCard("1")]),
    listPlaces: async () => [],
    listFirstLetter: async (request) => {
      asked.push(request);
      return firstLetterAnswer();
    },
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(300);
  await view.type(view.findByTestId("browse-results-search-input"), "k");
  await wait(400);
  assert.doesNotMatch(view.text(), /Dish 1/, "the old results are gone");
  assert.doesNotMatch(view.text(), /Type at least 2 letters/);
  assert.match(view.text(), /Popular dishes starting with “k”/);
  const text = view.text();
  assert.ok(text.indexOf("Kway Chap") < text.indexOf("Kopi O"), "the drink comes after the meals");
  assert.ok(text.indexOf("Kampong Fried Rice") < text.indexOf("Kopi O"));
  assert.equal(asked.at(-1)?.prefix, "k");
  await view.press(view.findByLabel(/^Kway Chap,/));
  const call = view.navigation.calls.at(-1);
  assert.equal(call?.args[0], "DishDetail");
  assert.equal((call?.args[1] as { dishId?: string }).dishId, "kway");
});

test("one letter on the Stalls tab lists the stalls that start with it", async () => {
  stubCatalog({
    listVenues: async () => page<CatalogRawVenueCard>([]),
    listPlaces: async () => [],
    listFirstLetter: async () => firstLetterAnswer(),
  });
  const view = await renderResults({ browseMode: "stalls", initialQuery: "k" });
  await wait(400);
  assert.match(view.text(), /Popular stalls starting with “k”/);
  assert.match(view.text(), /Kopi Corner/);
});

test("one letter with a filter on keeps the hint: the first-letter read applies no filters", async () => {
  let asked = 0;
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    listPlaces: async () => [],
    listFirstLetter: async () => {
      asked += 1;
      return firstLetterAnswer();
    },
  });
  const view = await renderResults({
    browseMode: "dishes",
    initialFilter: "Halal",
    initialQuery: "k",
  });
  await wait(400);
  assert.match(view.text(), /Type at least 2 letters/);
  assert.doesNotMatch(view.text(), /Kway Chap/);
  assert.equal(asked, 0);
});

test("a signed-in diner's palate and diet go with the first letter; the grid says it is for them", async () => {
  const asked: CatalogFirstLetterRequest[] = [];
  const profile = useProfileStore.getState().profile;
  useProfileStore.setState({
    profile: {
      ...profile,
      dietaryPreferences: ["halal"],
      tasteVector: { sweet: 2, spicy: 9, sour: 4, salty: 6, rich: 8, aromatic: 7 },
    },
  });
  useSessionStore.setState({ hasSkippedTasteQuiz: false });
  try {
    stubCatalog({
      listDishes: async () => page<CatalogRawDishCard>([]),
      listPlaces: async () => [],
      listFirstLetter: async (request) => {
        asked.push(request);
        return firstLetterAnswer({ basis: request.tasteVector ? "taste" : "popular" });
      },
    });
    const view = await renderResults({ browseMode: "dishes", initialQuery: "k" });
    await wait(400);
    assert.deepEqual(asked.at(-1)?.tasteVector, [2, 9, 4, 6, 8, 7]);
    assert.deepEqual(asked.at(-1)?.dietaryFlags, ["halal"]);
    assert.match(view.text(), /Dishes for you starting with “k”/);
  } finally {
    useProfileStore.setState({ profile });
  }
});

for (const width of [320, 390]) {
  test(`at ${width} wide the search row keeps Filters (SR4-6)`, async () => {
    resizeWindow(width);
    try {
      stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
      const view = await renderResults({ browseMode: "dishes" });
      await wait(400);
      assert.ok(view.findByLabel(/^Dish 1,/), "a card");
      const row = view.findByTestId("search-sticky-row");
      assert.ok(row?.contains(view.findByLabel(/^Filters and sort/)));
    } finally {
      resizeWindow(390);
    }
  });
}

test("a heart on a dish card saves it without opening it, and tapping again removes it (SR4-17)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  const heart = view.findByLabel("Save Dish 1");
  assert.ok(heart, "a heart on the card");
  const openCard = view.findByLabel(/^Dish 1,/);
  assert.ok(
    openCard && !openCard.contains(heart),
    "the heart is beside the card button, not inside it",
  );
  const calls = view.navigation.calls.length;
  await view.press(heart);
  await wait(200);
  assert.equal(view.navigation.calls.length, calls, "the card did not open");
  assert.ok(view.findByLabel("Remove Dish 1 from saved"));
  assert.ok(useProfileStore.getState().profile.favouriteDishIds.includes("1"));
  assert.ok(
    getTrackedAnalyticsEvents().some(
      (event) => event.event === "dish_favourited" && event.properties.surface === "search",
    ),
  );
  await view.press(view.findByLabel("Remove Dish 1 from saved"));
  await wait(200);
  assert.ok(view.findByLabel("Save Dish 1"));
  assert.equal(useProfileStore.getState().profile.favouriteDishIds.includes("1"), false);
});

test("stall cards have no heart (SR4-17)", async () => {
  stubCatalog({ listVenues: async () => page([stallCard("v1")]), listPlaces: async () => [] });
  const view = await renderResults({ browseMode: "stalls" });
  await wait(400);
  assert.equal(view.findByLabel(/^Save /), null);
});

test("a search that arrives on an open results screen is recorded too (SR4-30)", async () => {
  stubCatalog({ listDishes: async () => page([dishCard("1")]), listPlaces: async () => [] });
  function RouteHarness() {
    const [query, setQuery] = useState("laksa");
    return createElement(
      "div",
      null,
      createElement("button", { onClick: () => setQuery("mee pok"), "aria-label": "New search" }),
      createElement(
        NavigationRouteContext.Provider,
        {
          value: {
            key: "r2",
            name: "SearchResults",
            params: { browseMode: "dishes", initialQuery: query },
          } as never,
        },
        createElement(SearchResultsScreen),
      ),
    );
  }
  const view = await render(createElement(RouteHarness));
  await wait(300);
  await view.press(view.findByLabel("New search"));
  await wait(300);
  const lengths = getTrackedAnalyticsEvents()
    .filter((event) => event.event === "search_query")
    .map((event) => event.properties.query_length);
  assert.deepEqual(lengths, ["laksa".length, "mee pok".length]);
});

test("a GPS refresh keeps the list; Update for new location reloads it (SR4-26)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request: CatalogPageRequest) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  withGps();
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  const loads = requests.length;
  assert.equal(requests.at(-1)?.coordinate?.latitude, 1.28);
  assert.equal(view.findByLabel("Update for new location"), null);

  await act(async () => {
    useLocationStore.setState({ currentLocation: { latitude: 1.31, longitude: 103.87 } });
  });
  await wait(400);
  assert.equal(requests.length, loads, "walking does not reload the list");
  assert.ok(view.findByLabel("Update for new location"));

  await view.press(view.findByLabel("Update for new location"));
  await wait(400);
  assert.equal(requests.at(-1)?.coordinate?.latitude, 1.31);
  assert.equal(view.findByLabel("Update for new location"), null);
});

test("a new search starts from where the diner is now (SR4-26)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request: CatalogPageRequest) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  withGps();
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  await act(async () => {
    useLocationStore.setState({ currentLocation: { latitude: 1.31, longitude: 103.87 } });
  });
  await view.type(view.findByTestId("browse-results-search-input"), "laksa");
  // The empty result asks, the answer reloads the grid after its own pause.
  await wait(500);
  await wait(500);
  await wait(500);
  assert.equal(requests.at(-1)?.query, "laksa");
  assert.equal(requests.at(-1)?.coordinate?.latitude, 1.31);
  assert.equal(view.findByLabel("Update for new location"), null);
});

test("a card with no rating shows no rating, and both cards are the same size (SR4-19)", async () => {
  stubCatalog({
    listDishes: async () =>
      page([dishCard("1"), dishCard("2", { rating: undefined, reviewCount: 0 })]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  const rated = view.findByLabel(/^Dish 1,/);
  const unrated = view.findByLabel(/^Dish 2,/);
  assert.ok(rated && unrated);
  assert.match(rated.textContent ?? "", /\d\.\d \(\d+\)/, "a rated dish shows its rating");
  assert.doesNotMatch(unrated.textContent ?? "", /\d\.\d \(\d+\)/);
  assert.equal(rated.style.height, unrated.style.height, "the cards are one height");
});

test("a stall tap opens the stall page, whatever release the list came from", async () => {
  stubCatalog({
    listVenues: async () => ({
      ...page([stallCard("v1")]),
      releaseId: "excel-fallback-1",
    }),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "stalls" });
  await wait(400);
  await view.press(view.findByLabel(/^Laksa House v1,/));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: [
      "StallDetail",
      { venueId: "v1", prefill: { name: "Laksa House v1", locationName: "Maxwell Food Centre" } },
    ],
  });
});

test("a dish tap opens the dish page, whatever release the list came from", async () => {
  for (const releaseId of ["release-1", "excel-fallback-v1"]) {
    stubCatalog({ listDishes: async () => ({ ...page([dishCard("1")]), releaseId }) });
    const view = await renderResults({ browseMode: "dishes" });
    await view.press(view.findByLabel(/^Dish 1\b/));
    const call = view.navigation.calls.at(-1);
    assert.equal(call?.method, "navigate", releaseId);
    assert.equal(call?.args[0], "DishDetail", releaseId);
    assert.equal((call?.args[1] as { dishId?: string }).dishId, "1", releaseId);
    await cleanup();
    restore?.();
  }
});

test("a failed search shows Catalog unavailable with Retry, and Retry reads again", async () => {
  let reads = 0;
  stubCatalog({
    listDishes: async () => {
      reads += 1;
      if (reads === 1) throw new CatalogUnavailableError();
      return page([dishCard("1")]);
    },
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(300);
  assert.match(view.text(), /Catalog unavailable/);
  assert.doesNotMatch(view.text(), /Dish 1/);
  await view.press(view.findByText("Retry"));
  await wait(300);
  assert.match(view.text(), /Dish 1/);
  assert.doesNotMatch(view.text(), /Catalog unavailable/);
});

test("Search home: a stall suggestion with a venue id opens the stall; a chain's name searches", async () => {
  stubCatalog({
    suggest: async () => [
      { kind: "stall", label: "Sungei Road Laksa", venueId: "v9", subtitle: "Maxwell Food Centre" },
      { kind: "stall", label: "Ya Kun Kaya Toast" },
    ],
    listDishes: async () => page<CatalogRawDishCard>([]),
  });
  const view = await renderHome();
  await view.type(view.findByLabel("Search dishes, stalls, or hawker centres"), "sungei");
  await wait(400);
  assert.match(view.text(), /Stall · Maxwell Food Centre/);
  await view.press(view.findByLabel("Open Sungei Road Laksa, Stall at Maxwell Food Centre"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: ["StallDetail", { venueId: "v9", prefill: { name: "Sungei Road Laksa" } }],
  });

  await view.type(view.findByLabel("Search dishes, stalls, or hawker centres"), "ya kun");
  await wait(400);
  await view.press(view.findByLabel("Search Ya Kun Kaya Toast, Stall"));
  const call = view.navigation.calls.at(-1);
  assert.equal(call?.method, "navigate");
  assert.equal((call?.args[0] as string) ?? "", "SearchResults");
  assert.equal((call?.args[1] as { browseMode?: string }).browseMode, "stalls");
  assert.equal((call?.args[1] as { initialQuery?: string }).initialQuery, "Ya Kun Kaya Toast");
});

async function typeHome(view: RenderResult, text: string) {
  await view.type(view.findByLabel("Search dishes, stalls, or hawker centres"), text);
}

test("Search home types ahead: Search “xyz” first, then the top dishes and stalls (SR4-13)", async () => {
  const requests: { kind: string; request: CatalogPageRequest }[] = [];
  stubCatalog({
    suggest: async () => [{ kind: "food_type", label: "Laksa" }],
    listDishes: async (request: CatalogPageRequest) => {
      if (request.query) requests.push({ kind: "dishes", request });
      return page([dishCard("1", { name: "Curry Laksa", venueName: "Laksa House", price: 5.5 })]);
    },
    listVenues: async (request: CatalogPageRequest) => {
      requests.push({ kind: "stalls", request });
      return page([stallCard("v1", { name: "Laksa House", buildingName: "Maxwell Food Centre" })]);
    },
  });
  const view = await renderHome();
  await typeHome(view, "laksa");
  assert.ok(view.findByLabel("Finding matches"), "a skeleton while the matches load");
  await wait(700);
  assert.equal(view.findByLabel("Finding matches"), null);
  assert.deepEqual(
    requests.map((entry) => [entry.kind, entry.request.query, entry.request.limit]),
    // The results page's own first page (24), so pressing Search opens it from the cache.
    [
      ["dishes", "laksa", 24],
      ["stalls", "laksa", 24],
    ],
  );
  // "Search “laksa”" is the first row of the panel.
  const panel = view.findByLabel("Search suggestions");
  assert.ok(panel);
  assert.equal(panel.querySelector("button")?.getAttribute("aria-label"), "Search for laksa");
  assert.match(view.text(), /Curry Laksa/);
  assert.match(view.text(), /Laksa House · S\$5\.50/);
  assert.match(view.text(), /Maxwell Food Centre/);

  await view.press(view.findByLabel("Open Curry Laksa from Laksa House"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: [
      "DishDetail",
      {
        dishId: "1",
        source: "search_typeahead",
        // The row names the stall, so the dish page starts its stall read with the dish read.
        prefill: { name: "Curry Laksa", price: 5.5, venueId: "venue-1", venueName: "Laksa House" },
      },
    ],
  });
  await view.press(view.findByLabel("Open Laksa House at Maxwell Food Centre"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: [
      "StallDetail",
      { venueId: "v1", prefill: { name: "Laksa House", locationName: "Maxwell Food Centre" } },
    ],
  });
  const opened = getTrackedAnalyticsEvents().filter(
    (event) => event.event === "search_typeahead_opened",
  );
  assert.deepEqual(
    opened.map((event) => event.properties.kind),
    ["dish", "stall"],
  );

  await view.press(view.findByLabel("Search for laksa"));
  const call = view.navigation.calls.at(-1);
  assert.equal(call?.args[0], "SearchResults");
  assert.equal((call?.args[1] as { initialQuery?: string }).initialQuery, "laksa");
});

test("Search home typeahead: nothing found says so and the search row stays (SR4-13)", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async () => page<CatalogRawVenueCard>([]),
  });
  const view = await renderHome();
  await typeHome(view, "zzzzq");
  await wait(700);
  assert.match(view.text(), /No matches for “zzzzq”/);
  assert.ok(view.findByLabel("Search for zzzzq"), "the search row is still there");
});

test("Search home answers from the first letter: popular dishes, meals first, and stalls", async () => {
  const asked: CatalogFirstLetterRequest[] = [];
  const pageReads: string[] = [];
  stubCatalog({
    suggest: async () => [],
    listDishes: async (request: CatalogPageRequest) => {
      if (request.query) pageReads.push(request.query);
      return page<CatalogRawDishCard>([]);
    },
    listVenues: async (request: CatalogPageRequest) => {
      if (request.query) pageReads.push(request.query);
      return page<CatalogRawVenueCard>([]);
    },
    listFirstLetter: async (request) => {
      asked.push(request);
      return firstLetterAnswer();
    },
  });
  const view = await renderHome();
  await typeHome(view, "k");
  assert.ok(view.findByLabel("Search for k"), "the search row shows from the first letter");
  await wait(400);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.prefix, "k");
  assert.match(view.text(), /Popular dishes/);
  assert.match(view.text(), /Popular stalls/);
  const text = view.text();
  // Three rows: the two meals, then the drink only because nothing else is left.
  assert.ok(text.indexOf("Kway Chap") < text.indexOf("Kampong Fried Rice"));
  assert.ok(text.indexOf("Kampong Fried Rice") < text.indexOf("Kopi O"));
  assert.deepEqual(pageReads, [], "one or two letters never send the full searches");

  await view.press(view.findByLabel("Open Kway Chap from Ah Seng"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args[0], "DishDetail");
  const opened = getTrackedAnalyticsEvents().filter(
    (event) => event.event === "search_typeahead_opened",
  );
  assert.equal(opened.at(-1)?.properties.first_letter, true);
});

test("Search home on a server without the first-letter read shows no rows and no error", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async () => page<CatalogRawVenueCard>([]),
    listFirstLetter: async () => null,
  });
  const view = await renderHome();
  await typeHome(view, "k");
  await wait(400);
  assert.ok(view.findByLabel("Search for k"));
  assert.equal(view.findByLabel("Finding matches"), null);
  assert.doesNotMatch(view.text(), /Couldn't load matches|No matches/);
});

test("Search home typeahead: a failed load says so, is reported once, and keeps the search row (SR4-13)", async () => {
  const errors: unknown[] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  // reportError logs to the console in development; that is what this test reads.
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") errors.push(args[1]);
  };
  try {
    stubCatalog({
      suggest: async () => [],
      listDishes: async (request: CatalogPageRequest) => {
        if (request.query) throw new Error("matches down");
        return page<CatalogRawDishCard>([]);
      },
      listVenues: async () => page<CatalogRawVenueCard>([]),
    });
    const view = await renderHome();
    await typeHome(view, "laksa");
    await wait(700);
    assert.match(view.text(), /Couldn't load matches/);
    assert.ok(view.findByLabel("Search for laksa"));
    assert.equal(view.findByLabel("Finding matches"), null);
    assert.deepEqual(
      errors.map((error) => (error as Error).message),
      ["matches down"],
    );
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
});

test("Search home: one Near me entry, a Halal chip without a check mark, 44 pt recents (SR4-20, SR4-22)", async () => {
  useSearchStore.setState({ recentSearches: ["laksa"] });
  stubCatalog({ suggest: async () => [], listDishes: async () => page<CatalogRawDishCard>([]) });
  const view = await renderHome();
  assert.ok(view.findByLabel("Search near me dishes"));
  assert.equal(view.findByText("Browse dishes near you"), null);
  assert.doesNotMatch(view.findByLabel("Search halal dishes")?.textContent ?? "", /✓/);
  const remove = view.findByLabel("Remove laksa from recent searches");
  assert.equal(remove?.style.width, "44px");
  assert.equal(remove?.style.height, "44px");
});

test("Search rails extend beyond page gutters and both recent rows remain actionable", async () => {
  useSearchStore.setState({ recentSearches: ["laksa", "satay", "prata", "chicken rice"] });
  stubCatalog({
    suggest: async () => [{ kind: "food_type", label: "Laksa" }],
    listDishes: async () => page<CatalogRawDishCard>([]),
  });
  const view = await renderHome();
  const rows = [
    ...view.container.querySelectorAll<HTMLElement>('[data-testid="recent-searches-row"]'),
  ];
  assert.equal(rows.length, 3);
  assert.match(rows[0].textContent ?? "", /laksa.*chicken rice/);
  assert.match(rows[1].textContent ?? "", /satay/);
  assert.match(rows[2].textContent ?? "", /prata/);
  const rails = [
    ...rows,
    view.findByTestId("search-quick-filters-rail"),
    view.findByTestId("search-hawker-classics-rail"),
  ];
  for (const rail of rails) {
    assert.ok(rail);
    assert.equal(getComputedStyle(rail).marginLeft, "0px");
    assert.equal(getComputedStyle(rail).marginRight, "0px");
  }
  await view.press(view.findByLabel("Remove satay from recent searches"));
  assert.equal(view.findByLabel("Search satay again"), null);
  await view.press(view.findByLabel("Search chicken rice again"));
  const [route, params] = view.navigation.calls.at(-1)?.args ?? [];
  assert.equal(route, "SearchResults");
  assert.equal((params as { initialQuery?: string })?.initialQuery, "chicken rice");
  assert.equal((params as { source?: string })?.source, "search_recent");
});

test("ParsedQueryChips: diet and price words become filters and removable chips (SR4-2)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "halal laksa under $5" });
  const filterRail = view.findByTestId("search-results-filter-rail");
  assert.ok(filterRail);
  assert.equal(getComputedStyle(filterRail).marginLeft, "-16px");
  assert.equal(getComputedStyle(filterRail).marginRight, "-16px");
  await wait(400);
  const first = requests.at(-1);
  assert.equal(first?.query, "laksa", "the filter words are not searched for");
  assert.deepEqual(first?.dietaryFlags, ["halal"]);
  assert.equal(first?.maxPrice, 5);
  const chips = view.findByTestId("search-parsed-chips");
  assert.ok(chips, "the parsed filters show as chips");
  assert.match(chips.textContent ?? "", /Halal/);
  assert.match(chips.textContent ?? "", /Under S\$5/);
  // The input keeps what was typed.
  const input = view.findByTestId("browse-results-search-input") as HTMLInputElement;
  assert.equal(input.value, "halal laksa under $5");
  const applied = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_parse_applied",
  );
  assert.equal(applied?.properties.part_count, 2);
  assert.equal(applied?.properties.part_kinds, "dietary,price");

  // Removing the Halal chip searches for the word "halal" instead; the price stays a filter.
  await view.press(view.findByLabel(/^Halal, from your search/));
  await wait(400);
  const after = requests.at(-1);
  assert.equal(after?.query, "halal laksa");
  assert.deepEqual(after?.dietaryFlags, []);
  assert.equal(after?.maxPrice, 5);
  assert.equal(view.findByLabel(/^Halal, from your search/), null);
  assert.ok(view.findByLabel(/^Under S\$5, from your search/));
  const removed = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_parse_removed",
  );
  assert.equal(removed?.properties.part_kind, "dietary");
});

/** Swaps the mood-search call for the test; restored with the catalog stub after each test. */
function stubMoodSearch(answer: (query: string) => Promise<MoodSearchIntent | null>) {
  const ai = getHungryService().ai;
  const original = ai.parseMoodQuery;
  ai.parseMoodQuery = answer;
  const restoreCatalog = restore;
  restore = () => {
    ai.parseMoodQuery = original;
    restoreCatalog?.();
  };
}

const SOUPY_INTENT: MoodSearchIntent = {
  tasteShift: { sweet: 0, spicy: -2, sour: 0, salty: 0, rich: -1, aromatic: 0 },
  maxPrice: 8,
  dietaryFlags: [],
  keywords: ["soup"],
  summary: "soupy, light, under $8",
};

test("a plain-language search with no results is read by mood search and searched again", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      const matches = request.foodKeywords?.includes("soup") ?? false;
      return page(matches ? [dishCard("1", { name: "Fish Soup" })] : []);
    },
    listPlaces: async () => [],
  });
  const asked: string[] = [];
  stubMoodSearch(async (query) => {
    asked.push(query);
    return SOUPY_INTENT;
  });
  const view = await renderResults({
    browseMode: "dishes",
    initialQuery: "something light and soupy",
  });
  // The empty result asks, the answer reloads the grid after its own pause.
  await wait(500);
  await wait(500);
  await wait(500);
  assert.deepEqual(asked, ["something light and soupy"], "asked once, with the typed text");
  const last = requests.at(-1);
  assert.equal(last?.query, undefined, "the words that matched nothing are not searched again");
  assert.deepEqual(last?.foodKeywords, ["soup"]);
  assert.equal(last?.maxPrice, 8);
  assert.match(view.text(), /Fish Soup/);
  const note = view.findByTestId("search-mood-note");
  assert.ok(note, "the note says what was understood");
  assert.match(note.textContent ?? "", /soupy, light, under \$8/);
  const applied = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_mood_applied",
  );
  assert.equal(applied?.properties.dish_word_count, 1);
  assert.equal(applied?.properties.has_price, true);

  // Changing the text drops the reading: the new words are searched as typed.
  const input = view.findByTestId("browse-results-search-input") as HTMLInputElement;
  await view.type(input, "something light");
  await wait(500);
  assert.equal(view.findByTestId("search-mood-note"), null);
  assert.equal(requests.at(-1)?.query, "something light");
});

test("mood search is never asked about a single word", async () => {
  stubCatalog({ listDishes: async () => page<CatalogRawDishCard>([]), listPlaces: async () => [] });
  const asked: string[] = [];
  stubMoodSearch(async (query) => {
    asked.push(query);
    return SOUPY_INTENT;
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "xyzzy" });
  await wait(500);
  await wait(500);
  await wait(500);
  assert.deepEqual(asked, [], "a single word is never sent to Claude");
  assert.match(view.text(), /No dishes/);
});

test("an answer with nothing to filter on leaves the empty state alone", async () => {
  stubCatalog({ listDishes: async () => page<CatalogRawDishCard>([]), listPlaces: async () => [] });
  const asked: string[] = [];
  stubMoodSearch(async (query) => {
    asked.push(query);
    return { ...SOUPY_INTENT, keywords: [], maxPrice: undefined };
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "something very odd" });
  await wait(500);
  await wait(500);
  await wait(500);
  assert.deepEqual(asked, ["something very odd"], "asked once, not again after the answer");
  assert.equal(view.findByTestId("search-mood-note"), null);
  assert.match(view.text(), /No dishes/, "the empty state stays when the reading adds nothing");
});

test("parsed filters that find nothing fall back to the whole text, with a note and the chip kept (SR4-2)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      // Dietary tags are sparse: only the plain text finds the dish.
      const filtered = (request.dietaryFlags?.length ?? 0) > 0;
      return page(filtered ? [] : [dishCard("1", { name: "Vegetarian Bee Hoon" })]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "vegetarian bee hoon" });
  // The empty result switches to the whole text in a second step, which loads after its own pause.
  await wait(500);
  await wait(500);
  const first = requests[0];
  assert.equal(first?.query, "bee hoon");
  assert.deepEqual(first?.dietaryFlags, ["vegetarian"]);
  const last = requests.at(-1);
  assert.equal(last?.query, "bee hoon", "the dish words are searched, with the filters dropped");
  assert.deepEqual(last?.dietaryFlags, []);
  assert.match(view.text(), /Vegetarian Bee Hoon/);
  const note = view.findByTestId("search-parsed-relaxed-note");
  assert.ok(note, "the note says why the results changed");
  assert.match(note.textContent ?? "", /Nothing matched with Vegetarian/);
  assert.match(note.textContent ?? "", /these results are for "bee hoon"/);
  assert.ok(view.findByLabel(/^Vegetarian, from your search/), "the chip stays");
  assert.equal(view.findByText("No dishes"), null);
  const relaxedEvent = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_parse_relaxed",
  );
  assert.equal(relaxedEvent?.properties.part_count, 1);
  assert.equal(
    getTrackedAnalyticsEvents().some((event) => event.event === "search_zero_results"),
    false,
    "a search that is retried with the whole text is not a zero-result search",
  );

  // Removing the chip searches "vegetarian" as a word, and the note goes away.
  await view.press(view.findByLabel(/^Vegetarian, from your search/));
  await wait(400);
  assert.equal(view.findByTestId("search-parsed-relaxed-note"), null);
  assert.equal(requests.at(-1)?.query, "vegetarian bee hoon");
  assert.deepEqual(requests.at(-1)?.dietaryFlags, []);
});

test("a halal request never displays unconfirmed matches", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      return { ...page<CatalogRawDishCard>([]), halalUnconfirmedCount: 3 };
    },
    listVenues: async () => page<CatalogRawVenueCard>([]),
    listPlaces: async () => [],
    suggest: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "halal laksa under $5" });
  await wait(500);
  assert.ok(requests.every((request) => request.dietaryFlags?.includes("halal")));
  assert.match(
    view.findByTestId("search-halal-note")?.textContent ?? "",
    /3 matching dishes have unconfirmed Halal status/,
  );
  assert.ok(view.findByTestId("search-empty-state"));
  assert.ok(view.findByText("Nearest matches"));
  assert.ok(view.findByText("Add this dish"));
});

test("a submitted query enters recents only after a matching page", async () => {
  useSearchStore.setState({ recentSearches: [] });
  stubCatalog({
    listDishes: async (request) =>
      page(request.query === "laksa" ? [dishCard("test", { name: "Laksa" })] : []),
    listVenues: async () => page<CatalogRawVenueCard>([]),
    listPlaces: async () => [],
    suggest: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "zzzxq" });
  assert.deepEqual(useSearchStore.getState().recentSearches, []);
  await view.unmount();
  await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  assert.deepEqual(useSearchStore.getState().recentSearches, ["laksa"]);
});

test("SR5-1: when even the dish words find nothing there is no claim, just the empty state", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async () => page<CatalogRawVenueCard>([]),
    listPlaces: async () => [],
    suggest: async () => [{ kind: "food_type", label: "Chicken Rice" }],
  });
  const view = await renderResults({
    browseMode: "dishes",
    initialQuery: "halal laksa under $5",
  });
  await wait(500);
  await wait(500);
  assert.equal(view.findByTestId("search-parsed-relaxed-note"), null);
  assert.doesNotMatch(view.text(), /these results are for/);
  assert.ok(view.findByTestId("search-empty-state"));
  assert.match(view.text(), /No matches found/);
  assert.ok(view.findByLabel(/^Halal, from your search/), "the chips stay");
  assert.ok(view.findByLabel("Search Chicken Rice"), "popular searches are offered");
});

test("parsed filters that find results keep the filtered search and show no note", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "halal laksa" });
  await wait(400);
  assert.equal(requests.at(-1)?.query, "laksa");
  assert.equal(view.findByTestId("search-parsed-relaxed-note"), null);
});

test("a typed price cap lower than the Under S$6 chip wins, and the chip stays on its own (SR4-2)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  await renderResults({
    browseMode: "dishes",
    initialQuery: "laksa below 4",
    initialFilter: "Under S$6",
  });
  await wait(400);
  assert.equal(requests.at(-1)?.maxPrice, 4);
});

test("a query with no filter words has no chips and is sent as typed", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "chicken rice" });
  await wait(400);
  assert.equal(requests.at(-1)?.query, "chicken rice");
  assert.equal(view.findByTestId("search-parsed-chips"), null);
  assert.equal(
    getTrackedAnalyticsEvents().some((event) => event.event === "search_parse_applied"),
    false,
  );
});

test("a rate-limited search says to wait, not to check the connection, and Retry waits (SR4-15)", async () => {
  let calls = 0;
  stubCatalog({
    listDishes: async () => {
      calls += 1;
      throw new CatalogRateLimitedError();
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(400);
  assert.match(view.text(), /Too many searches/);
  assert.doesNotMatch(view.text(), /Check your connection/);
  const retry = view.findByText(/^Try again in \d+s$/);
  assert.ok(retry, "Retry shows the wait");
  const before = calls;
  await view.press(retry);
  await wait(50);
  assert.equal(calls, before, "Retry does nothing until the wait is over");
});

// ---- Search home

function fakeFlags(flags: Record<string, string>) {
  const state = { exposures: 0 };
  const source: ExperimentFlagSource = {
    peek: (key) => flags[key],
    expose: (key) => {
      state.exposures += 1;
      return flags[key];
    },
    hasLoaded: () => true,
    onChange: () => () => undefined,
  };
  return { state, source };
}

/** The experiment ships as a draft; tests run it as if it were live. */
function runExperiment() {
  const definition = EXPERIMENTS.search_home_featured_v1 as { status: string };
  const previous = definition.status;
  definition.status = "running";
  const previousRestore = restore;
  restore = () => {
    definition.status = previous;
    previousRestore?.();
  };
}

/** A real GPS fix, so the near arm is in play (SEARCH-V3); restored after the test. */
function withGps() {
  const previous = useLocationStore.getState();
  useLocationStore.setState({
    permission: "granted",
    currentLocation: { latitude: 1.2804, longitude: 103.8448 },
    manualCoordinate: undefined,
    manualLocation: undefined,
  });
  const previousRestore = restore;
  restore = () => {
    useLocationStore.setState({
      permission: previous.permission,
      currentLocation: previous.currentLocation,
      manualCoordinate: previous.manualCoordinate,
      manualLocation: previous.manualLocation,
    });
    previousRestore?.();
  };
}

async function renderHome() {
  const view = await renderScreen(DishSearchScreen as never, { name: "DishSearch" });
  await wait(50);
  await view.settle();
  return view;
}

test("Search home says when it is showing the saved copy of the catalog (SR4-31)", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => ({ ...page([dishCard("1")]), releaseId: "excel-fallback-v1" }),
  });
  const view = await renderHome();
  assert.ok(view.findByTestId("search-home-offline-copy"));
});

test("Search home control: the island-wide top 3, no star for an unreviewed dish (SEARCH-7)", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    suggest: async () => [],
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1"), dishCard("2", { rating: 0, reviewCount: 0 }), dishCard("3")]);
    },
  });
  runExperiment();
  withGps();
  const flags = fakeFlags({ search_home_featured_v1: "control" });
  setExperimentFlagSource(flags.source);
  const view = await renderHome();
  assert.match(view.text(), /Dishes to discover/);
  assert.deepEqual(requests[0], { limit: 3, sort: "quality" });
  assert.doesNotMatch(view.text(), /★/, "the star is a symbol, not a text glyph");
  assert.equal(
    (view.text().match(/4\.5 \(10\)/g) ?? []).length,
    2,
    "no 0.0 for the unreviewed dish",
  );
  assert.equal(flags.state.exposures, 1, "exposed once the section is on screen");
  await view.press(view.findByLabel("View Dish 1 from Stall 1"));
  const opened = getTrackedAnalyticsEvents().find(
    (event) => event.event === "search_home_featured_opened",
  );
  assert.deepEqual(opened?.properties, { position: 0, variant: "control" });
});

test("Search home near: the best dishes within 1.5 km, with distance", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    suggest: async () => [],
    listDishes: async (request) => {
      requests.push(request);
      return page([1, 2, 3, 4].map((n) => dishCard(String(n), { distanceMeters: 300 * n })));
    },
  });
  runExperiment();
  withGps();
  const flags = fakeFlags({ search_home_featured_v1: "near" });
  setExperimentFlagSource(flags.source);
  const view = await renderHome();
  assert.equal(requests[0]?.radiusMeters, 1_500);
  assert.equal(requests[0]?.limit, 6);
  assert.ok(requests[0]?.coordinate);
  assert.match(view.text(), /Dish 4/);
  assert.match(view.text(), /1\.2 km/);
  assert.equal(flags.state.exposures, 1);
});

test("Search home near falls back to the island-wide list when little is nearby", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    suggest: async () => [],
    listDishes: async (request) => {
      requests.push(request);
      return request.radiusMeters ? page([dishCard("near")]) : page([dishCard("a"), dishCard("b")]);
    },
  });
  runExperiment();
  withGps();
  setExperimentFlagSource(fakeFlags({ search_home_featured_v1: "near" }).source);
  const view = await renderHome();
  assert.equal(requests.length, 2);
  assert.match(view.text(), /Dish a/);
  assert.doesNotMatch(view.text(), /Dish near/);
});

test("Search home: nobody is exposed when the featured section never shows", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => page<CatalogRawDishCard>([]),
  });
  runExperiment();
  const flags = fakeFlags({ search_home_featured_v1: "near" });
  setExperimentFlagSource(flags.source);
  const view = await renderHome();
  assert.doesNotMatch(view.text(), /Dishes to discover/);
  assert.equal(flags.state.exposures, 0);
});

test("Search home back button does not name a tab (SEARCH-X5)", async () => {
  stubCatalog({ suggest: async () => [], listDishes: async () => page<CatalogRawDishCard>([]) });
  const view = await renderHome();
  assert.ok(view.findByLabel("Go back"));
  assert.equal(view.findByLabel("Go back to Discover"), null);
});

test("Search home reports a failed load once (SEARCH-21)", async () => {
  const errors: unknown[] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  // reportError logs to the console in development; that is what this test reads.
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") errors.push(args[1]);
  };
  try {
    stubCatalog({
      suggest: async () => {
        throw new Error("suggest down");
      },
      listDishes: async () => {
        throw new Error("featured down");
      },
    });
    const view = await renderHome();
    assert.doesNotMatch(view.text(), /Dishes to discover/);
    assert.deepEqual(errors.map((error) => (error as Error).message).sort(), [
      "featured down",
      "suggest down",
    ]);
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
});

test("SEARCH-V2: Search home waits for flags, so a late load never exposes an arm nobody saw", async () => {
  const requests: CatalogPageRequest[] = [];
  let resolveNear: () => void = () => undefined;
  stubCatalog({
    suggest: async () => [],
    listDishes: (request) => {
      requests.push(request);
      if (!request.radiusMeters) return Promise.resolve(page([dishCard("island")]));
      return new Promise((resolve) => {
        resolveNear = () => resolve(page([1, 2, 3].map((n) => dishCard(`near-${n}`))));
      });
    },
  });
  runExperiment();
  withGps();
  let loaded = false;
  let exposures = 0;
  const listeners: (() => void)[] = [];
  setExperimentFlagSource({
    peek: () => (loaded ? "near" : undefined),
    expose: () => {
      exposures += 1;
      return loaded ? "near" : undefined;
    },
    hasLoaded: () => loaded,
    onChange: (listener) => {
      listeners.push(listener);
      return () => undefined;
    },
  });
  const view = await renderHome();
  assert.equal(requests.length, 0, "no island-wide list is fetched before flags load");
  await act(async () => {
    loaded = true;
    for (const listener of listeners) listener();
  });
  await view.settle();
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.radiusMeters, 1_500, "the first list fetched is the user's arm");
  // The diner starts typing before the near list arrives: the section never showed.
  await view.type(view.findByLabel("Search dishes, stalls, or hawker centres"), "laksa");
  await act(async () => resolveNear());
  await view.settle();
  assert.equal(exposures, 0);
});

test("SEARCH-V2: when flags never load, the island-wide list shows after a short wait, unexposed", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => page([dishCard("1"), dishCard("2"), dishCard("3")]),
  });
  runExperiment();
  withGps();
  let exposures = 0;
  setExperimentFlagSource({
    peek: () => undefined,
    expose: () => {
      exposures += 1;
      return undefined;
    },
    hasLoaded: () => false,
    onChange: () => () => undefined,
  });
  const view = await renderHome();
  assert.doesNotMatch(view.text(), /Dishes to discover/);
  await wait(1_600);
  await view.settle();
  assert.match(view.text(), /Dishes to discover/);
  assert.equal(exposures, 0);
});

test("SEARCH-V3: without a GPS fix or a picked area the near arm is not served or exposed", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    suggest: async () => [],
    listDishes: async (request) => {
      requests.push(request);
      return page([dishCard("1"), dishCard("2"), dishCard("3")]);
    },
  });
  runExperiment();
  useLocationStore.setState({
    permission: "denied",
    manualCoordinate: undefined,
    manualLocation: undefined,
  });
  const flags = fakeFlags({ search_home_featured_v1: "near" });
  setExperimentFlagSource(flags.source);
  const view = await renderHome();
  assert.match(view.text(), /Dishes to discover/);
  assert.ok(
    requests.every((request) => !request.radiusMeters),
    "no radius request",
  );
  assert.deepEqual(requests[0], { limit: 3, sort: "quality" });
  assert.equal(flags.state.exposures, 0);
});

/** Calls the grid's onEndReached (the jsdom FlashList stub never scrolls). */
async function reachEnd(view: RenderResult) {
  const node = view.container.querySelector('[data-stub="FlashList"]') as unknown as Record<
    string,
    unknown
  >;
  assert.ok(node, "the grid renders");
  const fiberKey = Object.keys(node).find((key) => key.startsWith("__reactFiber$"));
  let fiber = fiberKey
    ? (node[fiberKey] as { memoizedProps?: Record<string, unknown>; return?: unknown })
    : undefined;
  while (fiber && typeof fiber.memoizedProps?.onEndReached !== "function") {
    fiber = fiber.return as typeof fiber;
  }
  const onEndReached = fiber?.memoizedProps?.onEndReached as (() => void) | undefined;
  assert.ok(onEndReached, "the grid pages on reaching the end");
  await act(async () => onEndReached());
  await view.settle();
}

test("SEARCH-20: an expired release mid-scroll reloads page 1 on the active release", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push({ ...request });
      if (requests.length === 1) {
        return { ...page([dishCard("old")]), releaseId: "release-old", nextCursor: "c1" };
      }
      if (request.cursor) throw new CatalogReleaseExpiredError();
      return { ...page([dishCard("fresh")]), releaseId: "release-new" };
    },
  });
  const view = await renderResults({ browseMode: "dishes" });
  assert.match(view.text(), /Dish old/);
  await reachEnd(view);
  assert.equal(requests[1]?.cursor, "c1");
  assert.equal(requests[1]?.releaseId, "release-old");
  assert.equal(requests[2]?.cursor, undefined, "page 1 again");
  assert.equal(requests[2]?.releaseId, undefined, "not pinned to the expired release");
  assert.match(view.text(), /Dish fresh/);
  assert.doesNotMatch(view.text(), /Dish old/);
  assert.equal(view.findByText(/Couldn't load more|Retry/), null);
});

test("SEARCH-19: Search all of Singapore applies only to the scope it was tapped for", async () => {
  const requests: { mode: string; request: CatalogPageRequest }[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push({ mode: "dishes", request });
      return page<CatalogRawDishCard>([]);
    },
    listVenues: async (request) => {
      requests.push({ mode: "stalls", request });
      return page<CatalogRawVenueCard>([]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await view.press(view.findByText("Search all of Singapore"));
  await wait(100);
  await view.settle();
  assert.equal(requests.at(-1)?.request.radiusMeters, 30_000, "widened for this browse");
  const stallsTab = Array.from(view.container.querySelectorAll('[role="tab"]')).find(
    (tab) => tab.textContent === "Stalls",
  ) as HTMLElement;
  await view.press(stallsTab);
  await wait(100);
  await view.settle();
  await wait(100);
  const last = requests.at(-1);
  assert.equal(last?.mode, "stalls");
  assert.notEqual(last?.request.radiusMeters, 30_000, "a new scope starts at the normal radius");
  assert.ok(view.findByText("Search all of Singapore"), "and offers to widen again");
});

test("SEARCH-9: a typed query that settles sends one search_query; quick typing sends none", async () => {
  stubCatalog({
    listDishes: async () => page([dishCard("1")]),
    suggest: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "mee" });
  // act() flushes renders when it ends: one short wait lands the debounced load, the next
  // covers the 1.5 s settle timer that load arms.
  const settleTyping = async () => {
    await wait(400);
    await wait(1_800);
  };
  // Looked up each time: the field can re-mount as the screen state changes.
  const input = () => view.findByTestId("browse-results-search-input");
  await view.type(input(), "me");
  await wait(300);
  await view.type(input(), "");
  await settleTyping();
  const typed = () =>
    getTrackedAnalyticsEvents().filter(
      (event) => event.event === "search_query" && event.properties.source === "results_typed",
    );
  assert.equal(typed().length, 0, "text cleared before it settled is not a search");

  await view.type(input(), "lak");
  await wait(300);
  await view.type(input(), "laksa");
  await settleTyping();
  assert.equal(typed().length, 1);
  assert.equal(typed()[0].properties.query_length, 5);
  await settleTyping();
  assert.equal(typed().length, 1, "staying on the results does not log it again");
});

// ---- Round five (SR5-3, SR5-6, SR5-8, SR5-10)

test("SR5-8: typeahead rows show a 40 pt thumbnail when there is a photo or logo, a symbol tile otherwise", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () =>
      page([dishCard("1", { name: "Curry Laksa", imageUrl: "https://example.com/d.jpg" })]),
    listVenues: async () =>
      page([
        stallCard("v1", { name: "Laksa House", logoUrl: "https://example.com/logo.png" }),
        stallCard("v2", { name: "Laksa Corner" }),
      ]),
  });
  const view = await renderHome();
  await typeHome(view, "laksa");
  await wait(700);
  const dishRow = view.findByLabel("Open Curry Laksa from Stall 1");
  const logoRow = view.findByLabel("Open Laksa House at Maxwell Food Centre");
  const plainRow = view.findByLabel("Open Laksa Corner at Maxwell Food Centre");
  const photo = '[data-stub="expo-image.Image"]';
  assert.ok(dishRow?.querySelector(photo), "the dish photo");
  assert.ok(logoRow?.querySelector(photo), "the stall logo");
  assert.equal(plainRow?.querySelector(photo), null, "no photo: the symbol tile");
  assert.equal(
    plainRow
      ?.querySelector("[style*='width: 40px']")
      ?.getAttribute("style")
      ?.includes("height: 40px"),
    true,
  );
});

test("SR5-10: the Search home clear button is a 44 pt square", async () => {
  stubCatalog({ suggest: async () => [], listDishes: async () => page<CatalogRawDishCard>([]) });
  const view = await renderHome();
  await typeHome(view, "lak");
  const clear = view.findByLabel("Clear search");
  assert.equal(clear?.style.width, "44px");
  assert.equal(clear?.style.height, "44px");
});

test("SR5-6: an empty result offers the other tab's count, popular searches and recents", async () => {
  useSearchStore.setState({ recentSearches: ["chicken rice", "zzz"] });
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async (request) => {
      requests.push(request);
      return page([stallCard("v1"), stallCard("v2")]);
    },
    listPlaces: async () => [],
    suggest: async (text) =>
      text
        ? []
        : [
            { kind: "food_type", label: "Laksa" },
            { kind: "food_type", label: "Chicken Rice" },
          ],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "zzz" });
  // The empty result asks, the answer reloads the grid after its own pause.
  await wait(500);
  await wait(500);
  await wait(500);
  assert.ok(view.findByTestId("search-empty-state"));
  assert.ok(view.findByText("2 stalls match “zzz”"), "the other tab's count");
  assert.equal(requests.at(-1)?.query, "zzz");
  assert.equal(requests.at(-1)?.limit, 1, "a count request, not a page");
  assert.ok(view.findByLabel("Search Laksa"), "popular searches");
  assert.ok(view.findByLabel("Search chicken rice again"), "recent searches");
  assert.equal(view.findByLabel("Search zzz again"), null, "not the query that just failed");

  // A popular chip searches it; the other tab's button switches tabs.
  await view.press(view.findByLabel("Search Laksa"));
  await wait(400);
  assert.equal(
    (view.findByTestId("browse-results-search-input") as HTMLInputElement).value,
    "Laksa",
  );
});

test("SR5-6: the other tab's button switches to it", async () => {
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async () => page([stallCard("v1")]),
    listPlaces: async () => [],
    suggest: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "zzz" });
  // The empty result asks, the answer reloads the grid after its own pause.
  await wait(500);
  await wait(500);
  await wait(500);
  await view.press(view.findByText("1 stall matches “zzz”"));
  await wait(400);
  assert.match(view.text(), /1 stall open now for “zzz”/, "the Stalls tab is showing");
  assert.ok(view.findByLabel(/^Laksa House v1/));
});

test("results are one column of rows, the same with or without a photo", async () => {
  stubCatalog({
    listDishes: async () =>
      page([{ ...dishCard("1"), imageUrl: "https://example.com/1.jpg" }, dishCard("2")]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  await wait(400);
  for (const id of ["1", "2"]) {
    const row = view.findByTestId(`search-card-dishes-${id}`);
    assert.ok(row, `row ${id}`);
    // The heart is beside the row's button: a button inside a button is invalid HTML on web.
    assert.equal(row.querySelector('button, [role="button"]'), null);
  }
  const results = readFileSync("src/app/screens/search/SearchResultsScreen.tsx", "utf8");
  assert.doesNotMatch(results, /numColumns/);
});

test("SR5-3: cards press down 0.97 over 120 ms (PressableScale) and list rows highlight", () => {
  const results = readFileSync("src/app/screens/search/SearchResultsScreen.tsx", "utf8");
  const home = readFileSync("src/app/screens/search/DishSearchScreen.tsx", "utf8");
  const row = readFileSync("src/components/search/SearchResultRow.tsx", "utf8");
  assert.match(row, /<PressableScale/);
  assert.match(results, /<SearchResultRow[\s\S]*?testID=\{`search-card-/);
  assert.match(home, /<SearchResultRow[\s\S]*?accessibilityLabel=\{`View \$\{dish\.name\}/);
  assert.match(home, /style=\{\(\{ pressed \}\) => rowStyle\(pressed\)\}/);
  const pressable = readFileSync("src/components/ui/PressableScale.tsx", "utf8");
  assert.match(pressable, /PRESS_SCALE = 0\.97/);
  assert.match(pressable, /PRESS_DURATION_MS = 120/);
});

test("Open now is on by default and hides stalls whose hours say closed, once the hours are read (1.3)", async () => {
  stubCatalog({
    listDishes: async () => page([dishCard("1"), dishCard("2")]),
    listPlaces: async () => [],
  });
  const discovery = getHungryService().discovery;
  const originalRead = discovery.getVenuesByIds;
  const asked: string[][] = [];
  const stall = (id: string, isOpen: boolean) =>
    ({
      id,
      buildingId: "maxwell",
      name: `Stall ${id}`,
      unitNumber: "",
      floor: "",
      isOpen,
      // A false flag only closes a stall that says why.
      closureNotice: isOpen ? undefined : "Closed for the day",
      topDishId: "",
      operatingHours: "Daily 24 hours",
      deliveryLinks: [],
    }) as unknown as Awaited<ReturnType<typeof originalRead>>[number];
  discovery.getVenuesByIds = async (ids: string[]) => {
    asked.push(ids);
    // A closed flag reads as closed at any hour of the day, so the test does not depend on the clock.
    return [stall("venue-1", true), stall("venue-2", false)];
  };
  try {
    const view = await renderResults({ browseMode: "dishes" });
    await wait(400);
    assert.deepEqual(asked, [["venue-1", "venue-2"]], "one batched read on mount by default");
    assert.ok(view.findByLabel("Remove Open now filter"));
    assert.ok(view.findByLabel(/^Dish 1,/), "the open stall's dish stays");
    assert.equal(
      view.findByLabel(/^Dish 2,/),
      null,
      "the closed stall's dish is hidden by default",
    );
    await view.press(view.findByLabel("Remove Open now filter"));
    await wait(200);
    assert.ok(view.findByLabel(/^Dish 2,/), "turning it off brings the dish back");
    await view.press(view.findByLabel("Filters and sort"));
    await view.press(view.findByText("Open now"));
    await wait(400);
    assert.equal(view.findByLabel(/^Dish 2,/), null, "turning Open now back on hides it again");
  } finally {
    discovery.getVenuesByIds = originalRead;
  }
});

test("Open now checks a few pages for an open stall, then stops and asks", async () => {
  const cursors: (string | undefined)[] = [];
  let holdNext: Promise<void> | undefined;
  stubCatalog({
    listDishes: async (request) => {
      cursors.push(request.cursor);
      const number = cursors.length;
      if (request.cursor) await holdNext;
      return { ...page([dishCard(`p${number}`)]), matchCount: 60, nextCursor: `cursor-${number}` };
    },
    listPlaces: async () => [],
  });
  const discovery = getHungryService().discovery;
  const originalRead = discovery.getVenuesByIds;
  const openIds = new Set<string>();
  discovery.getVenuesByIds = (async (ids: string[]) =>
    ids.map((id) => ({
      id,
      isOpen: true,
      operatingHours: openIds.has(id) ? "Daily 24 hours" : "Daily closed",
    }))) as unknown as typeof originalRead;
  try {
    let release!: () => void;
    holdNext = new Promise((resolve) => {
      release = resolve;
    });
    const view = await renderScreen(SearchResultsScreen as never, {
      name: "SearchResults",
      params: { browseMode: "dishes", initialQuery: "laksa" },
    });
    await wait(100);
    assert.match(view.text(), /Checking which stalls are open/);
    assert.doesNotMatch(view.text(), /No matches found/);
    assert.doesNotMatch(view.text(), /60 dishes/, "the full count is not the open count");
    release();
    await wait(600);
    assert.equal(cursors.length, 4, "first page plus three extra lookahead pages");
    assert.match(view.text(), /Nothing open so far/);
    assert.doesNotMatch(view.text(), /No matches found/);

    // Going on is the diner's choice; the count is of open dishes.
    openIds.add(`venue-p${cursors.length + 1}`);
    await view.press(view.findByText("Check more stalls"));
    await wait(400);
    assert.match(view.text(), /1\+ dishes open now for “laksa”/);
  } finally {
    discovery.getVenuesByIds = originalRead;
  }
});

test("the other tab is offered only when it has results for the same filters and typed words", async () => {
  const counts: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async () => page<CatalogRawDishCard>([]),
    listVenues: async (request) => {
      counts.push(request);
      // Stalls match the word alone, never as halal under $5.
      return request.dietaryFlags?.includes("halal")
        ? page<CatalogRawVenueCard>([])
        : page([stallCard("v1")]);
    },
    listPlaces: async () => [],
    suggest: async () => [],
  });
  const view = await renderResults({
    browseMode: "dishes",
    initialQuery: "halal zzz",
    initialFilter: "Noodles",
  });
  await wait(500);
  await wait(500);
  await wait(500);
  assert.ok(view.findByTestId("search-empty-state"));
  assert.equal(counts.at(-1)?.query, "zzz");
  assert.deepEqual(counts.at(-1)?.dietaryFlags, ["halal"], "the typed halal is asked for too");
  assert.ok(counts.at(-1)?.foodKeywords?.length, "and the food filter");
  assert.doesNotMatch(view.text(), /stall matches/, "no way into another empty tab");
});

test("Search home: a chip picked for earlier text does not filter a recent search once the field is cleared", async () => {
  useSearchStore.setState({ recentSearches: ["laksa"] });
  stubCatalog({ suggest: async () => [], listDishes: async () => page<CatalogRawDishCard>([]) });
  const view = await renderScreen(DishSearchScreen as never, {
    name: "DishSearch",
    params: undefined,
  });
  const input = view.findByLabel("Search dishes, stalls, or hawker centres");
  await view.type(input, "mee");
  await view.press(view.findByText("Noodles"));
  await view.press(view.findByLabel("Search for mee"));
  const sent = () => (view.navigation.calls.at(-1)?.args[1] ?? {}) as Record<string, unknown>;
  assert.equal(sent().foodTypeTag, "noodles", "the chip beside the text is sent");

  await view.press(view.findByLabel("Clear search"));
  await view.press(view.findByText("laksa"));
  assert.equal(sent().initialQuery, "laksa");
  assert.equal(sent().foodTypeTag, undefined, "a chip that is no longer on screen is not");
});

test("a search from Search home adds one session signal, one from elsewhere still adds its own", async () => {
  stubCatalog({
    suggest: async () => [],
    listDishes: async () => page([dishCard("1")]),
    listPlaces: async () => [],
  });
  const intents = () => useFeedFeedbackStore.getState().sessionIntents;
  useFeedFeedbackStore.getState().clearSessionIntents();
  const home = await renderScreen(DishSearchScreen as never, {
    name: "DishSearch",
    params: undefined,
  });
  await home.type(home.findByLabel("Search dishes, stalls, or hawker centres"), "laksa");
  await home.press(home.findByLabel("Search for laksa"));
  assert.equal(intents().length, 1);
  await renderResults(home.navigation.calls.at(-1)?.args[1] as Record<string, unknown>);
  assert.equal(intents().length, 1, "the results page does not count the same search again");

  useFeedFeedbackStore.getState().clearSessionIntents();
  await renderResults({ browseMode: "dishes", initialQuery: "mee pok" });
  assert.equal(intents().length, 1, "a link or the Map bar has no other recorder");
});

test("scrolling while a new search waits never sends the old page's cursor", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push({ ...request });
      return { ...page([dishCard("1")]), nextCursor: "laksa-page-2" };
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await view.type(view.findByTestId("browse-results-search-input"), "mee pok");
  await reachEnd(view);
  assert.equal(
    requests.some((request) => request.query === "mee pok" && request.cursor),
    false,
  );
  await wait(500);
  assert.deepEqual(
    requests.map((request) => [request.query, request.cursor]),
    [
      ["laksa", undefined],
      ["mee pok", undefined],
    ],
  );
  await reachEnd(view);
  assert.equal(requests.at(-1)?.cursor, "laksa-page-2", "the settled list still pages");
});

test("coming back from Reviews reads the dishes again and keeps the typed filters", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push({ ...request });
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa under $5" });
  assert.match(view.text(), /Dish 1/);
  await view.press(view.findByText("Reviews"));
  await view.settle();
  await view.press(view.findByText("Dishes"));
  await wait(100);
  await view.settle();
  assert.match(view.text(), /Dish 1/);
  assert.ok(requests.length > 1, "the list was read again");
  assert.ok(
    requests.every((request) => request.maxPrice === requests[0].maxPrice),
    "the price cap stays on",
  );
  const names = getTrackedAnalyticsEvents().map((event) => event.event);
  assert.equal(names.includes("search_parse_relaxed"), false);
  assert.equal(names.includes("search_zero_results"), false);
});

test("one letter after a typed diet word keeps the hint, not unfiltered first-letter dishes", async () => {
  let firstLetterReads = 0;
  stubCatalog({
    listDishes: async () => page([dishCard("1")]),
    listPlaces: async () => [],
    listFirstLetter: async () => {
      firstLetterReads += 1;
      return firstLetterAnswer({ dishes: [dishCard("pork", { name: "Lor Mee" })] });
    },
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "halal l" });
  await wait(300);
  assert.equal(firstLetterReads, 0);
  assert.doesNotMatch(view.text(), /Lor Mee/);
  assert.match(view.text(), /Type at least 2 letters/);
});

test("one letter after a failed search shows only the hint, not the old error or 'no matches'", async () => {
  stubCatalog({
    listDishes: async () => {
      throw new CatalogUnavailableError("down");
    },
    listFirstLetter: async () => null,
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  assert.match(view.text(), /Catalog unavailable/);
  await view.type(view.findByTestId("browse-results-search-input"), "l");
  await wait(300);
  assert.match(view.text(), /Type at least 2 letters/);
  assert.doesNotMatch(view.text(), /Catalog unavailable|Retry|No matches found/);
});

test("a sort that arrives on an open results screen is applied", async () => {
  const requests: CatalogPageRequest[] = [];
  stubCatalog({
    listDishes: async (request) => {
      requests.push({ ...request });
      return page([dishCard("1")]);
    },
    listPlaces: async () => [],
  });
  function RouteHarness() {
    const [sort, setSort] = useState<string | undefined>(undefined);
    return createElement(
      "div",
      null,
      createElement("button", { onClick: () => setSort("price"), "aria-label": "Cheapest first" }),
      createElement(
        NavigationRouteContext.Provider,
        {
          value: {
            key: "r3",
            name: "SearchResults",
            params: { browseMode: "dishes", initialQuery: "laksa", initialSort: sort },
          } as never,
        },
        createElement(SearchResultsScreen),
      ),
    );
  }
  const view = await render(createElement(RouteHarness));
  await wait(300);
  await view.press(view.findByLabel("Cheapest first"));
  await wait(300);
  assert.equal(requests.at(-1)?.sort, "price");
});

test("photos on screen are asked for first; only the next five rows load ahead", async (t) => {
  const photo = (n: number) => `https://cdn.example.sg/ahead-${n}.jpg`;
  const ahead: string[] = [];
  t.mock.method(Image, "prefetch", async (url: string) => {
    ahead.push(url);
    return true;
  });
  stubCatalog({
    listDishes: async () =>
      page(Array.from({ length: 24 }, (_, n) => dishCard(`a${n}`, { imageUrl: photo(n) }))),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialQuery: "laksa" });
  await wait(400);
  await view.settle();
  const drawn = view.container.querySelector(`[data-uri="${photo(0)}"]`);
  assert.equal(drawn?.getAttribute("data-priority"), "high");
  assert.deepEqual(ahead, [], "nothing is queued in front of the photos on screen");

  const list = view.container.querySelector('[data-stub="FlashList"]') as HTMLElement & {
    __showRows: (first: number, last: number) => void;
  };
  list.__showRows(0, 2);
  assert.deepEqual(ahead, [3, 4, 5, 6, 7].map(photo));
  await wait(0);
  list.__showRows(2, 4);
  assert.deepEqual(ahead.slice(5), [8, 9].map(photo), "each photo is asked for once");
});

test("stall search results render as compact list rows without the full-width photo banner", async () => {
  const banner = "https://cdn.example.sg/stall-banner.jpg";
  const dishPhoto = "https://cdn.example.sg/rep-dish.jpg";
  stubCatalog({
    listVenues: async () =>
      page([
        stallCard("v-photo", {
          name: "Banner Stall",
          imageUrl: banner,
          representativeDish: {
            id: "d-rep",
            name: "Signature Chicken Rice",
            imageUrl: dishPhoto,
            verificationStatus: "raw",
          },
          mainPrice: 6,
        }),
      ]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "stalls", initialQuery: "banner" });
  await wait(400);
  await view.settle();
  assert.equal(view.container.querySelector(`[data-uri="${banner}"]`), null);
  assert.equal(view.container.querySelector(`[data-uri="${dishPhoto}"]`), null);
  assert.match(view.text(), /Banner Stall/);
  assert.match(view.text(), /Mains around S\$6\.00/);
});

test("dish results show dish rating pills and label unqueried personalized results Top results", async () => {
  stubCatalog({
    listDishes: async () =>
      page([
        dishCard("r1", {
          name: "Chicken Rice",
          venueId: "v-rated",
          rating: 4.6,
          reviewCount: 42,
        }),
        dishCard("r2", {
          name: "Plain Noodle",
          venueId: "v-unrated",
          rating: 0,
          reviewCount: 0,
        }),
      ]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes", initialSort: "relevance" });
  await wait(400);
  await view.settle();
  assert.match(view.text(), /4\.6 \(42\)/);
  assert.match(view.text(), /Top results/);
  await view.press(view.findByLabel(/^Sort by,/));
  await wait(50);
  const radios = Array.from(view.container.querySelectorAll('[role="radio"]'));
  assert.equal(radios.length, 4);
  assert.match(radios[0]?.textContent ?? "", /Top results/);
});

test("SearchResults hides the Reviews tab when hideReviewsTab is true", async () => {
  stubCatalog({
    listDishes: async () => page([dishCard("1", { name: "Laksa" })]),
    listPlaces: async () => [],
  });
  const view = await renderScreen(SearchResultsScreen as never, {
    name: "SearchResults",
    params: {
      browseMode: "dishes",
      initialSort: "relevance",
      hideReviewsTab: true,
    },
  });
  await wait(300);
  await view.settle();
  const tabs = Array.from(view.container.querySelectorAll('[role="tab"]')).map(
    (tab) => tab.textContent,
  );
  assert.deepEqual(tabs, ["Dishes", "Stalls"]);
});

test("SearchResults disables native back-swipe on Stalls and Reviews tabs so swiping cycles Dishes <-> Stalls <-> Reviews", async () => {
  stubCatalog({
    listDishes: async () => page([dishCard("1", { name: "Laksa" })]),
    listVenues: async () =>
      page([
        {
          id: "v1",
          buildingId: "maxwell",
          name: "Stall 1",
          buildingName: "Maxwell Food Centre",
          menuCount: 3,
          verificationStatus: "raw",
          menuRightsStatus: "merchant_owned",
          mediaRightsStatus: "merchant_owned",
        },
      ]),
    listPlaces: async () => [],
  });
  const view = await renderResults({ browseMode: "dishes" });
  const gestureCalls: boolean[] = [];
  const originalSetOptions = view.navigation.setOptions;
  view.navigation.setOptions = ((options: { gestureEnabled?: boolean }) => {
    if (typeof options.gestureEnabled === "boolean") gestureCalls.push(options.gestureEnabled);
    return originalSetOptions?.(options);
  }) as typeof view.navigation.setOptions;

  const findTab = (label: string) =>
    Array.from(view.container.querySelectorAll<HTMLElement>('[role="tab"]')).find(
      (tab) => tab.textContent === label,
    ) ?? null;

  await view.press(findTab("Stalls"));
  await wait(100);
  assert.equal(gestureCalls.at(-1), false, "Stalls tab disables stack back-swipe");

  await view.press(findTab("Reviews"));
  await wait(100);
  assert.equal(gestureCalls.at(-1), false, "Reviews tab disables stack back-swipe");

  await view.press(findTab("Dishes"));
  await wait(100);
  assert.equal(gestureCalls.at(-1), true, "Dishes tab restores stack back-swipe");
});
