import assert from "node:assert/strict";
import test, { afterEach, before, beforeEach, mock } from "node:test";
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
  // Pin the clock to a Singapore lunchtime: the home meal section follows the hour, so the tests must not depend on when they run.
  mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T04:30:00Z") });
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
  mock.timers.reset();
  await m.renderKit.cleanup();
  await m.renderKit.settle();
  m.provider.setMockServiceProvider();
});

test("State 1: 3+ eligible picks shows Your top 3", async () => {
  const { useHomeVarietyStore } = await import("@/store/useHomeVarietyStore");
  useHomeVarietyStore.setState({ recentShownIds: [], avoidIds: [] });
  serveFeed([mealRow(1), mealRow(2), mealRow(3), mealRow(4)]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card);
  assert.match(card.textContent ?? "", /Your top 3 for/);
  // This renderer supplies no native window measurements. Even if the same
  // dishes are raw rail candidates, none can have a qualifying impression.
  const rows = Array.from(card.querySelectorAll('[data-testid^="top-picks-dish-"]'));
  assert.equal(rows.length, 3);
  for (const row of rows) {
    const id = row.getAttribute("data-testid")!.slice("top-picks-dish-".length);
    assert.ok(!useHomeVarietyStore.getState().recentShownIds.includes(id), id);
  }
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
  assert.equal(view.navigation.calls.at(-1)?.args[0], "SearchResults");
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
  const restrictedRows = [1, 2, 3, 4, 5].map((index) => ({
    ...nearbyMeal(index),
    dish_name: index === 5 ? mealRow(1).top_dish_name : mealRow(index).top_dish_name,
    dietary_flags: ["halal"],
    certification_status: index === 2 ? "muslim_owned" : "muis_halal",
    certification_scope: "outlet",
    dietary_claims: [
      {
        dish_id: nearbyMeal(index).dish_id,
        venue_id: index === 4 ? "previous-outlet" : nearbyMeal(index).venue_id,
        requirement: "halal",
        status: "verified",
        source_type: "certification",
        source_reference: `fixture-certificate-${index}`,
        verified_at: "2020-01-01T00:00:00Z",
        expires_at: "2099-01-01T00:00:00Z",
        scope: "outlet",
      },
    ],
  }));
  fake.rpc.get_top_picks_nearby_v1 = () => ({
    data: restrictedRows.map((row, i) => (i === 0 ? { ...row, dietary_claims: [] } : row)),
    error: null,
  });
  fake.tables.dishes = () => ({
    data: restrictedRows.map((row, i) => ({
      ...row,
      id: row.dish_id,
      description: i === 4 ? "Contains pork" : undefined,
    })),
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 300));
  assert.match(card.textContent ?? "", /Stall 1/);
  assert.match(card.textContent ?? "", /Stall 3/);
  assert.doesNotMatch(card.textContent ?? "", /Stall [245]/);
});

test("Top 3 excludes tag-only results even when the fallback feed supplies the same dietary flag", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal"] },
  }));
  serveFeed([mealRow(1)], ["dish-1"]);
  fake.rpc.get_top_picks_nearby_v1 = () => ({
    data: [{ ...nearbyMeal(), dietary_flags: ["halal"] }],
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
  assert.ok(view.findByTestId("home-top-picks-empty"), view.text().slice(0, 300));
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

function nearbyMeal(index = 1) {
  const row = mealRow(index);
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
  const analytics = await import("@/lib/analytics");
  analytics.clearTrackedAnalyticsEvents();
  for (let n = 0; n < 5; n++) {
    const before = visible();
    assert.equal(before.length, 3);
    await view.press(view.findByTestId("top-picks-refresh")!);
    await m.renderKit.settle();
    assert.notDeepEqual(visible(), before);
  }
  // This test never supplies native layout measurements. Cycling through every
  // pick must still work, without assigning a synthetic rejection to pick #1.
  const events = analytics.getTrackedAnalyticsEvents();
  assert.equal(events.filter((e) => e.event === "top_picks_refresh_cycle").length, 5);
  assert.equal(events.filter((e) => e.event === "rec_negative_signal").length, 0);
});

test("Top 3 checks outlet-bound serving descriptions even without dietary filters", async () => {
  serveFeed([]);
  const rows = [nearbyMeal(1), nearbyMeal(2)];
  fake.rpc.get_top_picks_nearby_v1 = () => ({ data: rows, error: null });
  fake.tables.dishes = () => ({
    data: rows.map((row) => ({
      id: row.dish_id,
      venue_id: row.venue_id,
      description: row === rows[0] ? "Serves 4 people" : "Individual portion",
    })),
    error: null,
  });
  await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.match(card?.textContent ?? "", /Stall 2/);
  assert.doesNotMatch(card?.textContent ?? "", /Stall 1/);
});
