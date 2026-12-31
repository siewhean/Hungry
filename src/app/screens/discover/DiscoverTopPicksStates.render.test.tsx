import assert from "node:assert/strict";
import test, { afterEach, before, beforeEach } from "node:test";
import { createElement } from "react";

import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { resetSharedReads } from "@/lib/services/supabase/shareInFlight";
import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type Imports = {
  DiscoverEntryScreen: typeof import("./DiscoverEntryScreen").DiscoverEntryScreen;
  provider: typeof import("@/lib/services/serviceProvider");
  useLifecycleStore: typeof import("@/store/useLifecycleStore").useLifecycleStore;
  useLocationStore: typeof import("@/store/useLocationStore").useLocationStore;
  useProfileStore: typeof import("@/store/useProfileStore").useProfileStore;
  renderKit: typeof import("@/test/render");
  sessions: typeof import("@/test/render/sessions");
};
let m: Imports;

const DEFAULT_LOCATION = { latitude: 1.2813, longitude: 103.8458 };
const HALAL_FLAG_ID = "flag-halal";

function mealRow(index: number, overrides: Record<string, unknown> = {}) {
  // All-day/supper-safe Singapore meals so these state tests pass at every hour (including 22:00–05:00 SGT).
  const names = ["Fish Porridge", "Laksa", "Fish Soup", "Egg Prata", "Minced Pork Noodles"];
  return {
    venue_id: `venue-${index}`,
    venue_name: `Stall ${index}`,
    venue_logo_url: null,
    building_id: "building-1",
    building_name: "Maxwell Food Centre",
    planning_area: "Downtown Core",
    is_open: true,
    operating_hours: "Mon-Sun 00:00-24:00",
    distance_meters: 120 * index,
    top_dish_id: `dish-${index}`,
    top_dish_name: names[(index - 1) % names.length]!,
    top_dish_image: `https://cdn.example.sg/dish-${index}.jpg`,
    top_dish_rating: 4.5,
    top_dish_review_count: 10 + index,
    top_dish_price: 5 + index,
    cuisine_tags: ["chinese"],
    rank_score: 10 - index,
    ...overrides,
  };
}

function serveFeed(rows: Record<string, unknown>[], halalDishIds: string[] = []) {
  fake.rpc.get_discovery_feed_by_location = () => ({ data: rows, error: null });
  fake.rpc.count_venues_in_area = () => ({ data: rows.length, error: null });
  fake.rpc.count_venues_in_planning_area = () => ({ data: rows.length, error: null });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  fake.rpc.get_item_details = () => ({ data: [], error: null });
  fake.tables.dish_dietary_flags = () => ({
    data: halalDishIds.map((dishId) => ({ dish_id: dishId, dietary_flag_id: HALAL_FLAG_ID })),
    error: null,
  });
  fake.tables.dietary_flags = () => ({
    data: [{ id: HALAL_FLAG_ID, slug: "halal" }],
    error: null,
  });
  fake.tables.dish_taste_vectors = () => ({ data: [], error: null });
  fake.tables.dishes = () => ({
    data: rows.map((row) => ({
      id: row.top_dish_id,
      availability_flags: [],
    })),
    error: null,
  });
}

function setLiveLocation() {
  m.useLocationStore.setState({
    permission: "granted",
    gpsBadgeState: "live",
    lastLocationFixAt: Date.now(),
    currentLocation: { ...DEFAULT_LOCATION, latitude: DEFAULT_LOCATION.latitude + 0.0001 },
    manualCoordinate: undefined,
    manualLocation: undefined,
    manualPlaceName: undefined,
  });
}

before(async () => {
  m = {
    DiscoverEntryScreen: (await import("./DiscoverEntryScreen")).DiscoverEntryScreen,
    provider: await import("@/lib/services/serviceProvider"),
    useLifecycleStore: (await import("@/store/useLifecycleStore")).useLifecycleStore,
    useLocationStore: (await import("@/store/useLocationStore")).useLocationStore,
    useProfileStore: (await import("@/store/useProfileStore")).useProfileStore,
    renderKit: await import("@/test/render"),
    sessions: await import("@/test/render/sessions"),
  };
});

beforeEach(async () => {
  resetSharedReads();
  (await import("@/features/discover/topPicksNearbyCache")).clearTopPicksNearbyCache();
  await clearCachedDiscoverFeed();
  await m.sessions.enterScenario("user");
  m.provider.setSupabaseServiceProvider();
  m.provider.getCatalogRawService().clearCache();
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  fake.tables = {};
  setLiveLocation();
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      dietaryPreferences: [],
      favouriteDishIds: [],
      reviewedDishIds: [],
      maxDishBudget: undefined,
    },
  }));
  m.useLifecycleStore.setState({
    snapshot: null,
    welcomeBackDismissed: false,
    welcomeBackShown: false,
  });
});

afterEach(async () => {
  await m.renderKit.cleanup();
  await m.renderKit.settle();
  m.provider.setMockServiceProvider();
});

test("State 1: 3+ eligible picks shows Your top 3", async () => {
  serveFeed([mealRow(1), mealRow(2), mealRow(3), mealRow(4)]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card);
  assert.match(card.textContent ?? "", /Your top 3 for/);
});

test("State 2: 2 eligible picks shows both without padding", async () => {
  serveFeed([mealRow(1), mealRow(2), mealRow(3, { distance_meters: 1400 })]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
  assert.match(card.textContent ?? "", /Your top 2 for/);
  assert.match(card.textContent ?? "", /Stall 1/);
  assert.match(card.textContent ?? "", /Stall 2/);
  assert.doesNotMatch(card.textContent ?? "", /Stall 3/);
});

test("State 3: 1 eligible pick shows single recommendation", async () => {
  serveFeed([
    mealRow(1),
    mealRow(2, { distance_meters: 1400 }),
    mealRow(3, { distance_meters: 1500 }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
  assert.match(card.textContent ?? "", /Your pick for/);
  assert.match(card.textContent ?? "", /Stall 1/);
  assert.doesNotMatch(card.textContent ?? "", /Stall [23]/);
});

test("State 4: 0 eligible picks explains why and offers recovery action", async () => {
  serveFeed([mealRow(1, { distance_meters: 1400 }), mealRow(2, { distance_meters: 1500 })]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
  const empty = document.querySelector('[data-testid="home-top-picks-empty"]');
  assert.ok(empty, view.text().slice(0, 300));
  assert.match(empty.textContent ?? "", /within 1 km right now/);
  const browseBtn = view.findByTestId("top-picks-browse-wider");
  assert.ok(browseBtn);
  await view.press(browseBtn);
  assert.equal(view.navigation.calls.at(-1)?.args[0], "QuickBites");
});

test("State 5: cold-start user with no taste profile still sees contextual Top 3 picks", async () => {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
      favouriteDishIds: [],
      reviewedDishIds: [],
    },
  }));
  serveFeed([mealRow(1), mealRow(2), mealRow(3)]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
  assert.match(card.textContent ?? "", /Your top 3 for/);
});

test("State 6: dietary preferences enabled keeps Top 3 visible with compliant dishes only", async () => {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      dietaryPreferences: ["halal"],
    },
  }));
  serveFeed([mealRow(1), mealRow(2), mealRow(3)], ["dish-1", "dish-3"]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
  assert.match(card.textContent ?? "", /Stall 1/);
  assert.match(card.textContent ?? "", /Stall 3/);
  assert.doesNotMatch(card.textContent ?? "", /Stall 2/);
});

test("State 7: availability failure shows recoverable retry state and reloads on tap", async () => {
  let failAvailability = true;
  serveFeed([mealRow(1), mealRow(2), mealRow(3)]);
  fake.tables.dishes = () =>
    failAvailability
      ? { error: { code: "PT503", message: "Service unavailable" } }
      : {
          data: [1, 2, 3].map((i) => ({ id: `dish-${i}`, availability_flags: [] })),
          error: null,
        };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const errCard = document.querySelector('[data-testid="home-top-picks-error"]');
  assert.ok(errCard, view.text().slice(0, 300));
  assert.match(errCard.textContent ?? "", /Nearby meal picks couldn’t load/);
  failAvailability = false;
  await view.press(view.findByTestId("top-picks-retry")!);
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
});

function nearbyMeal() {
  const row = mealRow(1);
  return {
    ...row,
    dish_id: row.top_dish_id,
    dish_name: row.top_dish_name,
    price: row.top_dish_price,
    venue_latitude: DEFAULT_LOCATION.latitude,
    venue_longitude: DEFAULT_LOCATION.longitude,
    coordinate_source: "venue",
    availability_flags: [],
    dietary_flags: [],
  };
}

test("a successful empty nearby result overrides eligible general feed rows", async () => {
  serveFeed([mealRow(1)]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: [], error: null });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.ok(view.findByTestId("home-top-picks-empty"));
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
});

test("nearby picks require actual availability evidence", async () => {
  serveFeed([mealRow(2)]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({
    data: [{ ...nearbyMeal(), availability_flags: null }],
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.ok(view.findByTestId("home-top-picks-error"));
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
});

test("nearby meals stay hidden if their closure check fails", async () => {
  serveFeed([mealRow(2)]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: [nearbyMeal()], error: null });
  fake.rpc.get_venue_closures = () => ({
    error: { code: "PT503", message: "Service unavailable" },
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.ok(view.findByTestId("home-top-picks-error"));
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
});

test("a verified dedicated meal can be absent from the general feed", async () => {
  serveFeed([mealRow(2)]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: [nearbyMeal()], error: null });
  await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.match(card?.textContent ?? "", /Stall 1/);
  assert.doesNotMatch(card?.textContent ?? "", /Stall 2/);
});

test("a general feed outage cannot replace verified dedicated meals with the offline screen", async () => {
  serveFeed([]);
  fake.rpc.get_discovery_feed_by_location = () => ({
    error: { code: "57014", message: "statement timeout" },
  });
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: [nearbyMeal()], error: null });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.ok(view.findByTestId("home-top-picks-hero"));
});

test("refresh still changes the visible picks after cycling through every meal", async () => {
  serveFeed([mealRow(1)]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({
    data: [1, 2, 3, 4].map((i) => ({
      ...nearbyMeal(),
      venue_id: mealRow(i).venue_id,
      venue_name: mealRow(i).venue_name,
      dish_id: mealRow(i).top_dish_id,
    })),
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const visible = () =>
    [...document.querySelectorAll('[data-testid^="top-picks-dish-"]')]
      .map((el) => el.getAttribute("data-testid"))
      .sort();
  for (let n = 0; n < 5; n++) {
    const before = visible();
    assert.equal(before.length, 3);
    await view.press(view.findByTestId("top-picks-refresh")!);
    await m.renderKit.settle();
    assert.notDeepEqual(visible(), before);
  }
});
