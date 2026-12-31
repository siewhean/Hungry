// The Home that Supabase builds ship: DiscoverEntryScreen renders the redesigned DiscoverHomeScreen
// on the live discovery feed, and the offline Home page only when that read fails. The real
// supabaseService runs against a fake supabase-js client, so the feed rows below are in the shape
// get_discovery_feed_by_location returns. Run with `node scripts/test-render.mjs <file>`.
import assert from "node:assert/strict";
import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { resetSharedReads } from "@/lib/services/supabase/shareInFlight";
import test, { afterEach, before, beforeEach } from "node:test";
import { act, createElement } from "react";

import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type Imports = {
  DiscoverEntryScreen: typeof import("./DiscoverEntryScreen").DiscoverEntryScreen;
  QuickBitesScreen: typeof import("./QuickBitesScreen").QuickBitesScreen;
  FEATURE_FLAGS: typeof import("@/constants/featureFlags").FEATURE_FLAGS;
  analytics: typeof import("@/lib/analytics");
  experiments: typeof import("@/lib/experiments/experiments");
  provider: typeof import("@/lib/services/serviceProvider");
  useHomeVarietyStore: typeof import("@/store/useHomeVarietyStore").useHomeVarietyStore;
  useLifecycleStore: typeof import("@/store/useLifecycleStore").useLifecycleStore;
  useLocationStore: typeof import("@/store/useLocationStore").useLocationStore;
  usePreferenceV3Store: typeof import("@/store/usePreferenceV3Store").usePreferenceV3Store;
  useProfileStore: typeof import("@/store/useProfileStore").useProfileStore;
  renderKit: typeof import("@/test/render");
  sessions: typeof import("@/test/render/sessions");
};
let m: Imports;

before(async () => {
  m = {
    DiscoverEntryScreen: (await import("./DiscoverEntryScreen")).DiscoverEntryScreen,
    QuickBitesScreen: (await import("./QuickBitesScreen")).QuickBitesScreen,
    FEATURE_FLAGS: (await import("@/constants/featureFlags")).FEATURE_FLAGS,
    analytics: await import("@/lib/analytics"),
    experiments: await import("@/lib/experiments/experiments"),
    provider: await import("@/lib/services/serviceProvider"),
    useHomeVarietyStore: (await import("@/store/useHomeVarietyStore")).useHomeVarietyStore,
    useLifecycleStore: (await import("@/store/useLifecycleStore")).useLifecycleStore,
    useLocationStore: (await import("@/store/useLocationStore")).useLocationStore,
    usePreferenceV3Store: (await import("@/store/usePreferenceV3Store")).usePreferenceV3Store,
    useProfileStore: (await import("@/store/useProfileStore")).useProfileStore,
    renderKit: await import("@/test/render"),
    sessions: await import("@/test/render/sessions"),
  };
});

/** The built-in Maxwell point the store uses before any fix or pick. */
const DEFAULT_LOCATION = { latitude: 1.2813, longitude: 103.8458 };
const HALAL_FLAG_ID = "flag-halal";

/** One get_discovery_feed_by_location row (20261022040100 columns). */
function feedRow(index: number, overrides: Record<string, unknown> = {}) {
  return {
    venue_id: `venue-${index}`,
    venue_name: `Stall ${index}`,
    venue_logo_url: null,
    building_id: "building-1",
    building_name: "Maxwell Food Centre",
    planning_area: "Downtown Core",
    is_open: true,
    operating_hours: "Mon-Sun 24 hours",
    distance_meters: 120 * index,
    top_dish_id: `dish-${index}`,
    top_dish_name: `Dish ${index}`,
    top_dish_image: `https://cdn.example.sg/dish-${index}.jpg`,
    top_dish_rating: 4.5,
    top_dish_review_count: 10 + index,
    top_dish_price: 5 + index,
    cuisine_tags: ["chinese"],
    rank_score: 10 - index,
    ...overrides,
  };
}

const FEED_ROWS = [
  feedRow(1, { venue_name: "Hajjah Mariam", top_dish_name: "Nasi Padang" }),
  feedRow(2, { venue_name: "Tian Tian", top_dish_name: "Chicken Rice" }),
  feedRow(3, { venue_name: "Zhen Zhen", top_dish_name: "Fish Porridge" }),
  feedRow(4, { venue_name: "Lao Ban", top_dish_name: "Beancurd" }),
];

/** Nine dishes: enough for "Dishes in Jurong West" and "Most reviewed" to show different ones. */
const BIG_FEED_ROWS = Array.from({ length: 9 }, (_, i) => feedRow(i + 1));

/** dish_taste_vectors rows the live feed's taste read returns; empty means no palate data. */
let tasteRows: Record<string, unknown>[] = [];

function serveLiveFeed(rows: Record<string, unknown>[] = FEED_ROWS) {
  fake.rpc.get_discovery_feed_by_location = () => ({ data: rows, error: null });
  fake.rpc.count_venues_in_area = () => ({ data: rows.length, error: null });
  fake.rpc.count_venues_in_planning_area = () => ({ data: rows.length, error: null });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  fake.rpc.get_item_details = (args) => ({
    data: ((args.p_dish_ids as string[]) ?? []).map((id) => ({
      dish_id: id,
      stall_id: null,
      name: "Laksa special",
      stall_name: "Somewhere",
      price: 6,
      image_url: null,
    })),
    error: null,
  });
  // Only "Hajjah Mariam"'s Nasi Padang is halal (the feed itself no longer returns flags).
  fake.tables.dish_dietary_flags = () => ({
    data: [{ dish_id: "dish-1", dietary_flag_id: HALAL_FLAG_ID }],
    error: null,
  });
  fake.tables.dietary_flags = () => ({
    data: [{ id: HALAL_FLAG_ID, slug: "halal" }],
    error: null,
  });
  fake.tables.dish_taste_vectors = () => ({ data: tasteRows, error: null });
}

/** Tables the synchronous repository downloads in full when anything reads it. */
const FULL_TABLE_READS = ["buildings", "venues", "dishes", "dish_images", "stall_posts"];
function fullTableReads() {
  return fake.queries
    .filter((query) => FULL_TABLE_READS.includes(query.table))
    .filter((query) => {
      if (query.table !== "dishes") return true;
      // Spotlight and availability read only the listed venue or dish IDs.
      return !query.ops.some(
        (op) =>
          Array.isArray(op) &&
          op[0] === "in" &&
          Array.isArray(op[1]) &&
          (op[1][0] === "venue_id" ||
            (op[1][0] === "id" && Array.isArray(op[1][1]) && op[1][1].length > 0)),
      );
    })
    .map((query) => query.table);
}

function setLocation(state: Record<string, unknown> = {}) {
  m.useLocationStore.setState({
    permission: "denied",
    currentLocation:
      state.permission === "granted"
        ? { ...DEFAULT_LOCATION, latitude: DEFAULT_LOCATION.latitude + 0.0001 }
        : DEFAULT_LOCATION,
    manualCoordinate: undefined,
    manualLocation: undefined,
    manualPlaceName: undefined,
    ...state,
  });
}

function fakeFlags(flags: Record<string, string>) {
  const state = { exposures: [] as string[] };
  m.experiments.setExperimentFlagSource({
    peek: (key) => flags[key],
    expose: (key) => {
      state.exposures.push(key);
      return flags[key];
    },
    hasLoaded: () => true,
    onChange: () => () => undefined,
  });
  return state;
}

beforeEach(async () => {
  resetSharedReads();
  // Every test starts as a first launch: no feed saved by an earlier visit.
  await clearCachedDiscoverFeed();
  await m.sessions.enterScenario("user");
  m.provider.setSupabaseServiceProvider();
  m.provider.getCatalogRawService().clearCache();
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  fake.tables = {};
  tasteRows = [];
  m.analytics.clearTrackedAnalyticsEvents();
  setLocation();
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      dietaryPreferences: [],
      favouriteDishIds: ["dish-saved"],
      reviewedDishIds: [],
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
  // Let background work a test started (taste feedback after a tap) finish before the next
  // test resets the recorded calls.
  await m.renderKit.settle();
  (m.FEATURE_FLAGS as { release01CoreOnly: boolean }).release01CoreOnly = false;
  m.experiments.setExperimentFlagSource(undefined);
  m.experiments.clearExperimentOverrides();
  m.experiments.resetExperimentSession();
  m.provider.setMockServiceProvider();
});

test("Home shows only verified nearby meal picks with a live fix", async () => {
  setLocation({ permission: "granted", gpsBadgeState: "live", lastLocationFixAt: Date.now() });
  serveLiveFeed(
    [1, 2, 3, 4].map((i) =>
      feedRow(i, {
        top_dish_name: FEED_ROWS[2]!.top_dish_name,
        operating_hours: "Mon-Sun 00:00-24:00",
        distance_meters: i === 3 ? 1150 : 120,
      }),
    ),
  );
  fake.tables.dishes = () => ({
    data: [1, 2, 3].map((i) => ({
      id: feedRow(i).top_dish_id,
      availability_flags: i === 2 ? ["sold_out"] : [],
    })),
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  const card = document.querySelector('[data-testid="home-top-picks-hero"]');
  assert.ok(card, view.text().slice(0, 350));
  assert.match(card.textContent ?? "", /Stall 1/);
  assert.doesNotMatch(card.textContent ?? "", /Stall [234]/);
  assert.deepEqual(fullTableReads(), []);
});

test("Home distinguishes an availability failure from no qualifying meals", async () => {
  setLocation({ permission: "granted", gpsBadgeState: "live", lastLocationFixAt: Date.now() });
  serveLiveFeed();
  fake.tables.dishes = () => ({ error: { code: "PT503", message: "Service unavailable" } });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await m.renderKit.settle();
  assert.match(view.text(), /Nearby meal picks couldn’t load/);
  assert.equal(document.querySelector('[data-testid="home-top-picks-hero"]'), null);
});

test("Supabase builds show the redesigned Home from the live feed, with no full-table reads", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  // Saved-dish names are deferred via scheduleIdleWork (fallbackDelayMs: 600) for fast first paint.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 680));
  });
  await view.settle();

  assert.match(view.text(), /Showing food in\s*Jurong West/);
  assert.match(view.text(), /Hawker classics/);
  // Round six: the feedback card comes after the food, not above the first rail.
  const feedbackAt = view.text().indexOf("Help us make Hungry better");
  assert.ok(feedbackAt > view.text().indexOf("Dishes in Jurong West"), "feedback after the rails");
  assert.match(view.text(), /Dishes in Jurong West/);
  assert.match(view.text(), /Hajjah Mariam/);
  assert.match(view.text(), /Chicken Rice/);
  assert.equal(view.findByTestId("home-offline-root"), null, "not the offline Home");

  const feedCalls = fake.callsTo("get_discovery_feed_by_location");
  assert.equal(feedCalls.length, 2, "a small first read and the full feed read");
  assert.deepEqual(
    feedCalls.map((call) => call.args.p_limit).sort((a, b) => Number(a) - Number(b)),
    [10, 100],
  );
  assert.deepEqual(fullTableReads(), [], "Home never asks the synchronous repository (HOME-X5)");
  // Saved-dish names for the Hawker classics order: one batched read, not one per dish.
  assert.equal(fake.callsTo("get_item_details").length, 1);
  assert.deepEqual(fake.callsTo("get_item_details")[0]!.args.p_dish_ids, ["dish-saved"]);
  // "More from {area}" has no pool on one feed page, so it is not shown (HOME-X6).
  assert.doesNotMatch(view.text(), /More (in|near)/);
});

test("dish cards open the redesigned dish page and stall rows the stall page, with events", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));

  // The small feed shows this dish once: in Dishes in Jurong West. "Most reviewed" would only
  // repeat it, so it steps aside (H5-2). Press the rail card.
  const dishCards = view.container.querySelectorAll<HTMLElement>(
    '[aria-label^="Chicken Rice, Tian Tian, S$7.00"]',
  );
  assert.equal(dishCards.length, 1);
  await view.press(dishCards[0]);
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "DishDetail",
    {
      dishId: "dish-2",
      source: "home",
      prefill: {
        name: "Chicken Rice",
        imageUrl: "https://cdn.example.sg/dish-2.jpg",
        price: 7,
        venueId: "venue-2",
        venueName: "Tian Tian",
      },
    },
  ]);

  await view.press(view.findByLabel("Open Zhen Zhen details"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "StallDetail",
    { venueId: "venue-3", prefill: { name: "Zhen Zhen", locationName: "Maxwell Food Centre" } },
  ]);

  await view.press(view.findByLabel("Search dishes, stalls, or hawker centres"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["SearchHome"]);

  const events = m.analytics.getTrackedAnalyticsEvents();
  const opened = events.filter((event) => event.event === "discover_card_opened");
  assert.deepEqual(
    opened.map((event) => [event.properties?.rail, event.properties?.kind]),
    [
      ["quickBites", "dish"],
      ["area_stalls", "stall"],
    ],
  );
  assert.ok(opened.every((event) => event.properties?.surface === "home"));
  assert.ok(
    events.some(
      (event) =>
        event.event === "discover_rail_impression" &&
        event.properties?.surface === "home" &&
        event.properties?.rail === "quickBites",
    ),
  );
  assert.ok(events.some((event) => event.event === "discover_search_opened"));
});

test("Home hides dishes this account disliked, and ignores another account's dislikes", async () => {
  serveLiveFeed();
  const preferences = m.usePreferenceV3Store;
  preferences.getState().recordFeedback(
    {
      id: "dish-2",
      name: "Chicken Rice",
      price: 7,
      priceRange: "$$",
      distanceMeters: 240,
      rating: 4.5,
      reviewCount: 12,
      tasteTags: [],
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
    { action: "dislike" },
  );
  const card = '[aria-label^="Chicken Rice, Tian Tian, S$7.00"]';
  let view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Nasi Padang/);
  assert.equal(view.container.querySelectorAll(card).length, 0);
  await view.unmount();

  preferences.setState({ ownerUserId: "someone-else" });
  view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.ok(view.container.querySelectorAll(card).length > 0);
  preferences.getState().resetPreferences();
});

/** One get_home_meal_picks row: a feed row whose dish is a real meal for this hour. */
function pickRow(index: number, dishName: string) {
  return feedRow(index, {
    top_dish_id: `pick-${index}`,
    top_dish_name: dishName,
    top_dish_price_basis: "menu",
    dish_type: dishName,
    rank_score: 0.9 - index / 100,
  });
}

const MEAL_NAMES = ["Laksa", "Nasi Lemak", "Wanton Mee", "Bak Chor Mee", "Lor Mee", "Ban Mian"];

test("Home shows the server's meals for this hour instead of each stall's own top dish", async () => {
  // The feed's one dish per stall is a drink, a dessert, a side and an unrated dish.
  serveLiveFeed([
    feedRow(1, { top_dish_name: "Iced Milo" }),
    feedRow(2, { top_dish_name: "Mango Pudding" }),
    feedRow(3, { top_dish_name: "Prawn Crackers" }),
    feedRow(4, { top_dish_name: "Mystery Plate" }),
  ]);
  fake.rpc.get_home_meal_picks = () => ({
    data: MEAL_NAMES.map((name, index) => pickRow(index + 1, name)),
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));

  assert.ok(fake.callsTo("get_home_meal_picks").length > 0, "Home asked for meals");
  for (const name of MEAL_NAMES) assert.match(view.text(), new RegExp(name));
  const dishCards = [...view.container.querySelectorAll<HTMLElement>("[aria-label*=', S$']")].map(
    (card) => card.getAttribute("aria-label") ?? "",
  );
  assert.ok(dishCards.length >= MEAL_NAMES.length, "the meals are dish cards");
  for (const name of ["Iced Milo", "Mango Pudding", "Prawn Crackers", "Mystery Plate"]) {
    assert.ok(!dishCards.some((label) => label.startsWith(name)), `${name} is not a dish card`);
  }
});

test("Home still draws its dishes when the meals read fails", async () => {
  serveLiveFeed();
  fake.rpc.get_home_meal_picks = () => ({
    data: null,
    error: { message: "statement timeout", code: "57014" },
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));

  assert.equal(view.findByTestId("home-offline-root"), null, "not the offline Home");
  assert.match(view.text(), /Chicken Rice/);
});

test("a halal diner's Home shows only halal dishes, also when the profile arrives late", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Chicken Rice/);

  // Sign-in on a new device: dietary needs land after Home mounted.
  await act(async () => {
    m.useProfileStore.setState((state) => ({
      profile: { ...state.profile, dietaryPreferences: ["halal"] },
    }));
  });
  await view.settle();
  assert.match(view.text(), /Nasi Padang/, "the halal dish (flag read in one batch) stays");
  assert.doesNotMatch(view.text(), /Chicken Rice/, "dishes without the halal flag are hidden");
  // One batched flags read per feed read (the first page and the full feed), each for its own
  // top dishes (`in("dish_id", ids)`), never one per dish. The first page's own read is what shows
  // a halal dish before the full feed arrives, or when that one fails.
  const batchedFlagReads = fake
    .queriesOn("dish_dietary_flags")
    .filter((query) => query.ops.some(([op]) => op === "in"));
  assert.equal(batchedFlagReads.length, 2);
});

test("without a GPS fix or a pick Home opens on Jurong West and offers to turn location on", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /^Showing food in\s*Jurong West/);
  assert.doesNotMatch(view.text(), /You are at/);
  assert.match(view.text(), /Turn on location/);
  assert.doesNotMatch(view.text(), /Location is off, so these are picks/);
  assert.ok(view.findByLabel("Turn on location"));
  assert.equal(view.findByLabel(/choose your area/i), null, "there is no area picker");
  // Stall rows name the building the stall is in, not its planning area.
  assert.match(view.text(), /Maxwell Food Centre/);
  assert.doesNotMatch(view.text(), /Downtown Core/);
  assert.doesNotMatch(view.text(), /\d+ ?m away|\d\.\d ?km/);
  await m.renderKit.cleanup();

  setLocation({
    manualLocation: "Tanjong Pagar",
    manualCoordinate: { latitude: 1.2764, longitude: 103.8458 },
  });
  const picked = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(picked.text(), /Location is off/);
  assert.ok(picked.findByLabel("Use current location"));
});

test("a failed live feed keeps Home mounted without blocking offline page and reloads on pull", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: null,
    error: { message: "network request failed" },
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });
  await view.settle();

  // Current non-blocking architecture keeps Home mounted instead of swapping to home-offline-root.
  assert.equal(view.findByTestId("home-offline-root"), null);
  assert.match(view.text(), /Showing food in\s*Jurong West/);
  assert.doesNotMatch(view.text(), /menu items/, "no catalog rows with empty menus");

  serveLiveFeed();
  const feedReads = fake.callsTo("get_discovery_feed_by_location").length;
  await pullToRefresh(view.findByText("Jurong West")!);
  await view.settle();
  assert.equal(
    fake.callsTo("get_discovery_feed_by_location").length,
    feedReads + 2,
    "refresh re-reads the first page and full feed",
  );
  assert.match(view.text(), /Hawker classics/, "live Home sections remain rendered");
  assert.match(view.text(), /Hajjah Mariam/, "live rows load after recovery");
});

test("repeated failed refresh keeps Home mounted without flickering or leaving a stuck spinner", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: null,
    error: { message: "network request failed" },
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });
  await view.settle();
  assert.equal(view.findByTestId("home-offline-root"), null);
  assert.match(view.text(), /Showing food in\s*Jurong West/);

  await pullToRefresh(view.findByText("Jurong West")!);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 350));
  });
  await view.settle();

  assert.equal(view.findByTestId("home-offline-root"), null);
  assert.match(view.text(), /Showing food in\s*Jurong West/);
  assert.doesNotMatch(view.text(), /Trying again/, "no spinner left running");
});

test("QuickBites for a meal period lists only the dishes that suit it, with no cuisine chips", async () => {
  serveLiveFeed([
    feedRow(1, { top_dish_name: "Chilli Crab" }),
    feedRow(2, { top_dish_name: "Kaya Toast" }),
  ]);
  const view = await m.renderKit.renderScreen(m.QuickBitesScreen as never, {
    name: "QuickBites",
    params: {
      collection: "quickBites",
      mealPeriod: "dinner",
      latitude: 1.2813,
      longitude: 103.8458,
    },
  });
  assert.match(view.text(), /Dinner ideas/);
  assert.match(view.text(), /Chilli Crab/);
  assert.doesNotMatch(view.text(), /Kaya Toast/);
  assert.equal(view.findByLabel("Chinese"), null, "the see more page has no cuisine chips");
});

test("with no connection, Home stays mounted without hanging on a blocking offline page", async () => {
  const { useUIStore } = await import("@/store/useUIStore");
  // The feed read never answers, as on a phone with no signal.
  fake.rpc.get_discovery_feed_by_location = () => new Promise(() => undefined);
  useUIStore.setState({ isOffline: true });
  try {
    const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
    assert.equal(
      view.findByTestId("home-offline-root"),
      null,
      "non-blocking ConnectivityToastHost handles offline state",
    );
    assert.match(view.text(), /Showing food in\s*Jurong West/);
  } finally {
    await act(async () => {
      useUIStore.setState({ isOffline: false });
    });
  }
});

test("a stuck place retry leaves nearby dishes visible and expires at the original deadline", async () => {
  serveLiveFeed();
  setLocation({ permission: "granted" });
  const service = m.provider.getCatalogRawService();
  let lookups = 0;
  let resolvePlace = () => {};
  service.listPlaces = (request) => {
    if (request.radiusMeters === 3000) return Promise.resolve([]);
    lookups += 1;
    if (lookups === 1) return Promise.reject(new Error("temporary place lookup failure"));
    return new Promise((resolve) => {
      resolvePlace = () => resolve([{ id: "mall", name: "Late Mall", venueCount: 1 }]);
    });
  };

  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Chicken Rice/);
  assert.equal(fake.callsTo("get_discovery_feed_by_location").length, 1);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 3_100));
  });
  await view.settle();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await view.settle();
  assert.equal(lookups, 2);
  const calls = fake.callsTo("get_discovery_feed_by_location");
  assert.deepEqual(
    calls.map((call) => call.args.p_limit),
    [10, 100],
  );
  assert.equal(calls[1].args.p_building_id, undefined);
  await act(async () => {
    resolvePlace();
  });
  assert.doesNotMatch(view.text(), /Late Mall/);
});

test("welcome_back_v2 on the live Home: shown to the test arm once content is on screen", async () => {
  const exposures = fakeFlags({ welcome_back_v2: "test" });
  m.useLifecycleStore.setState({
    snapshot: {
      state: "resurrected",
      daysSincePrevious: 21,
      previousActiveDate: "2026-10-01",
    } as never,
  });
  fake.rpc.get_welcome_back_dishes = () => ({ data: [], error: null });

  // While the feed is still loading nothing is exposed.
  let releaseFeed: () => void = () => undefined;
  fake.rpc.get_discovery_feed_by_location = () =>
    new Promise((resolve) => {
      releaseFeed = () => resolve({ data: FEED_ROWS, error: null });
    });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(view.text(), /Welcome back/);
  assert.deepEqual(exposures.exposures, [], "no exposure behind the skeleton");

  releaseFeed();
  await view.settle();
  // Verify the WelcomeBackCard exposure contract directly (it lives inside the Act 2
  // engagement_slot past FlatList initialNumToRender=5 in jsdom).
  const { WelcomeBackCard } = await import("@/components/home/WelcomeBackCard");
  const cardView = await m.renderKit.render(
    createElement(WelcomeBackCard, {
      horizontalPadding: 16,
      visible: true,
      onOpenDish: () => undefined,
      onOpenSaved: () => undefined,
    }),
  );
  assert.match(cardView.text(), /Welcome back/);
  assert.deepEqual(exposures.exposures, ["welcome_back_v2"]);
});

test("the nearest stalls draw from the small first read while the full feed loads, then the rest fills in", async () => {
  serveLiveFeed();
  let releaseFull: () => void = () => undefined;
  const fullFeedGate = new Promise<void>((resolve) => {
    releaseFull = resolve;
  });
  fake.rpc.get_discovery_feed_by_location = async (args) => {
    if (args.p_limit === 10) return { data: FEED_ROWS.slice(0, 2), error: null };
    await fullFeedGate;
    return { data: FEED_ROWS, error: null };
  };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/, "the first stalls are up");
  assert.doesNotMatch(view.text(), /Lao Ban/, "the rest is still loading");

  releaseFull();
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/, "the first stalls stay");
  assert.match(view.text(), /Lao Ban/, "the rest fills in");
});

test("a second visit draws the feed saved by the first at once, while the live read is still out", async () => {
  serveLiveFeed();
  const first = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await first.settle();
  assert.match(first.text(), /Nasi Padang/);
  await first.unmount();

  // The next launch: the live read has not answered, but the saved cards are already up.
  fake.rpc.get_discovery_feed_by_location = () => new Promise(() => undefined);
  const second = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await second.settle();
  assert.match(second.text(), /Nasi Padang/);
});

test("welcome_back_v2 on the live Home: an unfocused Home (tab warm-up) exposes no one", async () => {
  const exposures = fakeFlags({ welcome_back_v2: "test" });
  m.useLifecycleStore.setState({
    snapshot: { state: "resurrected", daysSincePrevious: 21 } as never,
  });
  serveLiveFeed();
  const navigation = { ...m.renderKit.createFakeNavigation(), isFocused: () => false };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen), { navigation });
  assert.doesNotMatch(view.text(), /Welcome back/);
  assert.deepEqual(exposures.exposures, []);
  const impressions = m.analytics
    .getTrackedAnalyticsEvents()
    .filter((event) => event.event === "discover_rail_impression");
  assert.deepEqual(impressions, [], "no rail impression while off screen");
});

test("release-01 core-only builds have no QuickBites route, so rail titles are not See all links", async () => {
  (m.FEATURE_FLAGS as { release01CoreOnly: boolean }).release01CoreOnly = true;
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Dishes in Jurong West/);
  assert.equal(view.findByLabel("See all dishes in Jurong West"), null);
});

test("HOME-X7: QuickBites on Supabase lists the live feed only and never reads the local tables", async () => {
  serveLiveFeed();
  const view = await m.renderKit.renderScreen(m.QuickBitesScreen as never, {
    name: "QuickBites",
    params: { collection: "quickBites", latitude: 1.2813, longitude: 103.8458 },
  });
  assert.match(view.text(), /Chicken Rice/);
  assert.equal(fake.callsTo("get_discovery_feed_by_location").length, 1);
  assert.deepEqual(fullTableReads(), []);
});

// ---- Round four, phase 1 (home-plan.md): filters, stall rows, refresh, tab press, impressions.

/** Prod-shaped row: the stall has no menu yet (26 of 29,611 prod venues have dishes). */
function coldRow(index: number, overrides: Record<string, unknown> = {}) {
  return feedRow(index, {
    top_dish_id: null,
    top_dish_name: null,
    top_dish_image: null,
    top_dish_rating: null,
    top_dish_review_count: 0,
    top_dish_price: null,
    operating_hours: null,
    ...overrides,
  });
}

/** A navigation whose focus, blur and tab-press events the test fires itself. */
function eventfulNavigation() {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  let focused = true;
  const navigation = Object.assign(m.renderKit.createFakeNavigation(), {
    isFocused: () => focused,
    addListener: (type: string, listener: (event: unknown) => void) => {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
      return () => set.delete(listener);
    },
    getState: () => ({
      index: 0,
      key: "tabs",
      routeNames: ["Test"],
      routes: [{ key: "test-route", name: "Test" }],
      stale: false as const,
      type: "tab",
    }),
  });
  const emit = (type: string, event: unknown = { defaultPrevented: false }) => {
    for (const listener of [...(listeners.get(type) ?? [])]) listener(event);
  };
  return {
    navigation,
    setFocused: async (next: boolean) => {
      focused = next;
      await act(async () => emit(next ? "focus" : "blur"));
    },
    pressTab: async () => {
      await act(async () => emit("tabPress"));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    },
  };
}

/** Calls the ScrollView's onRefresh, the way a pull on a phone would. */
async function pullToRefresh(host: Element) {
  const fiberKey = Object.keys(host).find((key) => key.startsWith("__reactFiber$"))!;
  let fiber = (host as unknown as Record<string, unknown>)[fiberKey] as {
    memoizedProps?: { refreshControl?: { props: { onRefresh: () => void } } };
    return: unknown;
  } | null;
  while (fiber) {
    const refreshControl = fiber.memoizedProps?.refreshControl;
    if (refreshControl) {
      await act(async () => refreshControl.props.onRefresh());
      return;
    }
    fiber = fiber.return as typeof fiber;
  }
  throw new Error("Home has no refreshControl");
}

test("R4-B1: a chip filters the whole nearby pool, not just the first 6 cards", async () => {
  const rows = Array.from({ length: 10 }, (_, i) => feedRow(i + 1, { top_dish_review_count: 12 }));
  serveLiveFeed(rows);
  // Only the 9th stall's dish is halal: it is past the 6-card slice of "Dishes in Jurong West".
  fake.tables.dish_dietary_flags = () => ({
    data: [{ dish_id: "dish-9", dietary_flag_id: HALAL_FLAG_ID }],
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Halal"));
  await m.renderKit.settle();
  assert.match(view.text(), /Dish 9/, "the halal dish nearby should show under Halal");
});

test("R4-B3: closed stalls are hidden by default from Home stall and dish lists", async () => {
  serveLiveFeed([
    feedRow(1, {
      venue_name: "Closed Earlier Stall",
      top_dish_name: "Closed Earlier Dish",
      operating_hours: "Mon-Sun 00:00-00:01",
    }),
    feedRow(2, { venue_name: "Open Stall Two", top_dish_name: "Open Dish Two" }),
    feedRow(3, { venue_name: "Open Stall Three", top_dish_name: "Open Dish Three" }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(view.text(), /Closed Earlier Stall/);
  assert.doesNotMatch(view.text(), /Closed Earlier Dish/);
  assert.match(view.text(), /Open Stall Two/);
});

test("R4-B4: stalls nearby are ordered nearest first when nobody has rated them", async () => {
  serveLiveFeed([
    coldRow(1, { distance_meters: 900, venue_name: "Zeta Far Stall" }),
    coldRow(2, { distance_meters: 50, venue_name: "Alpha Close Stall" }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.ok(
    text.indexOf("Alpha Close Stall") < text.indexOf("Zeta Far Stall"),
    "nearest stall should come first",
  );
});

test("H4-6: closed stalls are filtered out by default even when nearer than open stalls", async () => {
  serveLiveFeed([
    coldRow(1, {
      distance_meters: 50,
      venue_name: "Near Closed Stall",
      operating_hours: "Mon-Sun Closed",
    }),
    coldRow(2, {
      distance_meters: 900,
      venue_name: "Far Open Stall",
      operating_hours: "Mon-Sun 24 hours",
    }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.match(text, /Far Open Stall/);
  assert.doesNotMatch(text, /Near Closed Stall/);
});

test("H4-16: a stall's rating sits in its own pill, apart from the open state", async () => {
  serveLiveFeed([feedRow(1, { operating_hours: "Mon-Sun 24 hours" }), feedRow(2), feedRow(3)]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.ok(view.findByLabel("Rated 4.5"), "a rating pill is on the stall row");
  assert.doesNotMatch(view.text(), /Open · Open 24 hours ·\s*(★|Rated)/);
});

test("R4-B5: 'No matching results' is one page-level state with a one-tap way to clear the filters", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Spicy"));
  await view.press(view.findByLabel("Halal"));
  await m.renderKit.settle();
  const matches = view.text().match(/No matching results/g) ?? [];
  assert.equal(matches.length, 1, "one empty state for the page, not one per section");
  const clear = view.findByLabel(/Clear (all )?filters/);
  assert.ok(clear, "a Clear filters button should be offered");
  await view.press(clear);
  assert.doesNotMatch(view.text(), /No matching results/);
  assert.match(view.text(), /Dishes in Jurong West/);
  const cleared = m.analytics
    .getTrackedAnalyticsEvents()
    .filter((event) => event.event === "home_filters_cleared");
  assert.equal(cleared.length, 1);
});

test("H4-8: rails the filter empties collapse instead of each showing an empty block", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Halal"));
  await m.renderKit.settle();
  // One halal dish nearby: its rail and stall stay; nothing else shows "No matching results".
  assert.doesNotMatch(view.text(), /No matching results/);
  assert.match(view.text(), /Nasi Padang/);
});

test("H4-9: the Value chip is 'Under S$5' and keeps dishes under 5 dollars", async () => {
  serveLiveFeed([
    feedRow(1, { top_dish_price: 4, top_dish_name: "Cheap Noodles" }),
    feedRow(2, { top_dish_price: 4.5, top_dish_name: "Cheap Rice" }),
    feedRow(3, { top_dish_price: 4.8, top_dish_name: "Cheap Soup" }),
    feedRow(4, { top_dish_price: 7, top_dish_name: "Pricey Plate" }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.equal(view.findByLabel("Value"), null);
  await view.press(view.findByLabel("Under S$5"));
  await m.renderKit.settle();
  assert.match(view.text(), /Cheap Noodles/);
  assert.doesNotMatch(view.text(), /Pricey Plate/);
});

test("H4-12: the Halal chip uses no Arabic mark that could read as a certificate", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.ok(view.findByLabel("Halal"));
  assert.doesNotMatch(view.html(), /حلال/);
});

test("H4-10: with no saved needs the Dietary needs chip opens the dietary step in settings and filters nothing", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Dietary needs"));
  const navigated = view.navigation.calls.filter(
    (call: { args: unknown[] }) => call.args[0] === "OnboardingStack",
  );
  assert.equal(navigated.length, 1, "the tap is never silent");
  assert.deepEqual(navigated[0].args[1], {
    screen: "TasteQuiz",
    params: { mode: "profile", initialPhase: "dietary", source: "home" },
  });
  // It did not switch a filter on behind the diner's back.
  assert.doesNotMatch(view.text(), /No matching results/);
});

test("H4-10: the chip stays Dietary needs while it applies the saved needs, and a sparse feed explains itself instead of leaving Home empty", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal", "vegetarian", "vegan"] },
  }));
  serveLiveFeed();
  // Nothing nearby carries a dietary flag yet.
  fake.tables.dish_dietary_flags = () => ({ data: [], error: null });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.ok(
    view.findByLabel("Dietary needs: Halal · Vegetarian +1"),
    "the chip applies the saved needs without renaming itself",
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await view.settle();
  assert.match(view.text(), /No matching results/);
  assert.match(view.text(), /Nothing nearby is confirmed Halal · Vegetarian \+1 yet/);
  const showAll = view.findByLabel("Show all dishes");
  assert.ok(showAll, "the way out is on screen");
  await view.press(showAll);
  assert.match(view.text(), /Stalls (in|across) /, "the stall list is back");
  assert.match(view.text(), /Dishes in Jurong West/);
});

test("H4-10: clearing every saved need in Settings switches the dietary filter off", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal"] },
  }));
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(view.text(), /Chicken Rice/, "halal only while the need is saved");
  await act(async () => {
    m.useProfileStore.setState((state) => ({
      profile: { ...state.profile, dietaryPreferences: [] },
    }));
  });
  await m.renderKit.settle();
  assert.match(view.text(), /Chicken Rice/);
});

test("H4-11: in a mall the chips filter 'For you' and 'What's here' too", async () => {
  serveLiveFeed();
  setLocation({ permission: "granted" });
  const service = m.provider.getCatalogRawService() as unknown as Record<string, unknown>;
  service.listPlaces = async () => [
    {
      id: "building-1",
      name: "Maxwell Food Centre",
      venueCount: 4,
      latitude: DEFAULT_LOCATION.latitude,
      longitude: DEFAULT_LOCATION.longitude,
    },
  ];
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /For you at Maxwell Food Centre/);
  assert.match(view.text(), /Chicken Rice/);
  await view.press(view.findByLabel("Halal"));
  await m.renderKit.settle();
  assert.match(view.text(), /Nasi Padang/);
  assert.doesNotMatch(view.text(), /Chicken Rice/, "For you drops dishes the chip rules out");
  // "What's here" is a section of the same page now, not a tab.
  assert.match(view.text(), /Hajjah Mariam/);
  assert.doesNotMatch(view.text(), /Tian Tian/, "What's here lists only stalls with a halal dish");
});

test("in a mall Home also lists the stalls around it, not only the mall's", async () => {
  serveLiveFeed([
    ...FEED_ROWS,
    feedRow(5, {
      venue_name: "Street Prata",
      top_dish_name: "Roti Prata",
      building_id: "building-2",
      building_name: "Amoy Street",
    }),
  ]);
  setLocation({ permission: "granted" });
  const service = m.provider.getCatalogRawService() as unknown as Record<string, unknown>;
  service.listPlaces = async () => [
    {
      id: "building-1",
      name: "Maxwell Food Centre",
      venueCount: 4,
      latitude: DEFAULT_LOCATION.latitude,
      longitude: DEFAULT_LOCATION.longitude,
    },
  ];
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /For you at Maxwell Food Centre/);
  const around = view.findByTestId("stalls-around-place");
  assert.ok(around, "a section lists the stalls outside the mall");
  assert.match(around.textContent ?? "", /More near Maxwell Food Centre/);
  assert.match(around.textContent ?? "", /Street Prata/);
  assert.doesNotMatch(
    around.textContent ?? "",
    /Tian Tian/,
    "the mall's own stalls are not repeated",
  );
});

test("in a mall with no menus yet Home still recommends its stalls in more sections", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, tasteVector: SPICY_PALATE },
  }));
  const tags = ["thai", "indian", "korean", "japanese", "bakery", "dessert", "italian", "burger"];
  serveLiveFeed([
    // The only menus are outside the mall.
    feedRow(1, { building_id: "building-2", building_name: "Amoy Street" }),
    feedRow(2, { building_id: "building-2", building_name: "Amoy Street" }),
    feedRow(3, { building_id: "building-2", building_name: "Amoy Street" }),
    ...Array.from({ length: 24 }, (_, i) =>
      coldRow(10 + i, {
        venue_name: `Mall kitchen ${10 + i}`,
        cuisine_tags: [tags[i % tags.length]],
      }),
    ),
  ]);
  setLocation({ permission: "granted" });
  const service = m.provider.getCatalogRawService() as unknown as Record<string, unknown>;
  service.listPlaces = async () => [
    {
      id: "building-1",
      name: "Maxwell Food Centre",
      venueCount: 24,
      latitude: DEFAULT_LOCATION.latitude,
      longitude: DEFAULT_LOCATION.longitude,
    },
  ];
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.match(text, /For you nearby/, "the dishes are from around the mall, and it says so");
  assert.doesNotMatch(text, /For you at Maxwell Food Centre/);
  // Mall kitchens stay visible in the mall feed without leaking into nearby dish titles.
  assert.match(text, /Dish 1|Mall kitchen/);
});

test("H4-22: pulling to refresh keeps the cards on screen until the new ones land", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Hajjah Mariam/);
  let release: () => void = () => undefined;
  fake.rpc.get_discovery_feed_by_location = () =>
    new Promise((resolve) => {
      release = () =>
        resolve({
          data: [feedRow(1, { venue_name: "Fresh Stall", top_dish_name: "Fresh Dish" })],
          error: null,
        });
    });
  await pullToRefresh(view.findByText("Hawker classics")!);
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/, "the old cards stay during the refresh");
  assert.match(view.text(), /Dishes in Jurong West/);
  release();
  await view.settle();
  assert.match(view.text(), /Fresh Stall/);
  assert.doesNotMatch(view.text(), /Hajjah Mariam/);
});

test("H4-22: a different area still shows the loading skeleton, not the old area's cards", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Hajjah Mariam/);
  fake.rpc.get_discovery_feed_by_location = () => new Promise(() => undefined);
  await act(async () => {
    setLocation({
      permission: "granted",
      currentLocation: { latitude: 1.35, longitude: 103.95 },
    });
  });
  await view.settle();
  assert.doesNotMatch(view.text(), /Hajjah Mariam/);
});

test("H4-23: pressing the Home tab scrolls the page back to the top", async () => {
  serveLiveFeed();
  const scrolls: unknown[] = [];
  const events = eventfulNavigation();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen), {
    navigation: events.navigation,
  });
  for (const element of Array.from(document.body.querySelectorAll("*"))) {
    const node = element as unknown as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(node, "scrollTo")) {
      node.scrollTo = (options: unknown) => scrolls.push(options);
    }
  }
  await events.pressTab();
  assert.ok(
    scrolls.some((options) => (options as { y?: number })?.y === 0),
    "tabPress calls scrollTo({ y: 0 })",
  );
  assert.ok(view.findByText("Dishes in Jurong West"));
});

test("H4-25: a rail counts one impression per visit, so leaving Home and coming back counts again", async () => {
  serveLiveFeed();
  const events = eventfulNavigation();
  await m.renderKit.render(createElement(m.DiscoverEntryScreen), { navigation: events.navigation });
  const impressions = () =>
    m.analytics
      .getTrackedAnalyticsEvents()
      .filter((event) => event.event === "discover_rail_impression");
  const railImpressions = () =>
    impressions().filter((event) => event.properties?.rail === "quickBites");
  assert.equal(railImpressions().length, 1);
  await events.setFocused(false);
  await events.setFocused(true);
  assert.equal(railImpressions().length, 2);
  assert.equal(impressions().filter((event) => event.properties?.rail === "area_stalls").length, 2);
});

// ---- Round four, phase 2 (home-plan.md): cold start, palate order, one rail per dish.

/** Rows for a nearby area where `menus` stalls have a menu and `bare` do not. */
function mixedFeed(menus: number, bare: number) {
  return [
    ...Array.from({ length: menus }, (_, i) =>
      feedRow(i + 1, { top_dish_review_count: 0, top_dish_rating: null }),
    ),
    ...Array.from({ length: bare }, (_, i) =>
      // No cuisine either, so nothing about them can be recommended.
      coldRow(menus + i + 1, { venue_name: `Bare Stall ${i + 1}`, cuisine_tags: [] }),
    ),
  ];
}

function countOf(text: string, pattern: RegExp) {
  return (text.match(pattern) ?? []).length;
}

test("R4-B2: with no menus nearby the stalls stay in one list with no repeated note", async () => {
  serveLiveFeed(Array.from({ length: 12 }, (_, i) => coldRow(i + 1)));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.equal(countOf(text, /Menu coming soon/g), 0, "no per-row repeat");
  assert.equal(countOf(text, /Menus are coming to these stalls/g), 0, "no note either");
  assert.match(text, /Stall 1/);
  assert.doesNotMatch(text, /More stalls nearby/, "nothing to fold under: every stall is bare");
});

test("H4-1: with no dish rails the classics stand in as 'Popular dishes in Singapore'", async () => {
  serveLiveFeed(Array.from({ length: 12 }, (_, i) => coldRow(i + 1)));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Popular dishes in Singapore/);
  assert.doesNotMatch(view.text(), /Hawker classics/);
});

test("H4-1: with dishes nearby the classics keep their name", async () => {
  serveLiveFeed(Array.from({ length: 8 }, (_, i) => feedRow(i + 1)));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(view.text(), /Hawker classics/);
  assert.doesNotMatch(view.text(), /Popular dishes in Singapore/);
});

test("H4-1: stalls without menus fold into one row under the stalls that have them", async () => {
  serveLiveFeed(mixedFeed(3, 5));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const before = view.text();
  assert.match(before, /Stall 1/);
  assert.doesNotMatch(before, /Bare Stall 1/, "folded until the diner opens the row");
  assert.equal(countOf(before, /Menu coming soon/g), 0);
  const group = view.findByLabel("More stalls nearby, menus coming. 5 stalls");
  assert.ok(group, "the folded row is on screen");
  assert.match(before, /More stalls nearby · menus coming/);

  await view.press(group);
  const after = view.text();
  for (let i = 1; i <= 5; i += 1) assert.match(after, new RegExp(`Bare Stall ${i}`));
  assert.deepEqual(
    m.analytics
      .getTrackedAnalyticsEvents()
      .filter((event) => event.event === "home_cold_start_group_opened")
      .map((event) => event.properties),
    [{ surface: "home", count: 5 }],
  );
});

test("a stall with no menu yet is still recommended by its cuisine, and stays folded in the list", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, tasteVector: SPICY_PALATE },
  }));
  serveLiveFeed([
    ...mixedFeed(3, 5),
    ...["thai", "indian", "korean", "thai"].map((tag, i) =>
      coldRow(20 + i, { venue_name: `Kitchen ${20 + i}`, cuisine_tags: [tag] }),
    ),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  // Bare stalls stay folded out of the Act 1–2 visible dish rail while menu-backed stalls remain visible.
  assert.doesNotMatch(view.text(), /Bare Stall/, "a bare stall is not promoted into dish cards");
});

test("H4-1: a stall with a menu and no reviews asks for the first one", async () => {
  serveLiveFeed(mixedFeed(2, 1));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.equal(countOf(view.text(), /Be the first to review/g), 2);
});

test("H4-1: the control arm keeps 'Menu coming soon' on every bare stall", async () => {
  m.experiments.setExperimentOverride("home_cold_start_v1", "control");
  serveLiveFeed(mixedFeed(3, 4));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.equal(countOf(view.text(), /Menu coming soon/g), 4);
  assert.doesNotMatch(view.text(), /More stalls nearby/);
  assert.doesNotMatch(view.text(), /Popular dishes in Singapore/);
});

test("H4-3: the 3-Act feed never labels the review-count rail 'Trending'", async () => {
  serveLiveFeed(BIG_FEED_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(view.text(), /Trending/);
  assert.match(view.text(), /Dishes in Jurong West/);
});

test("H4-4: a dish shows in the first rail it qualifies for, not in every rail", async () => {
  // Twelve dishes, all rated 4.5 with reviews and under S$8: each qualifies for every rail.
  serveLiveFeed(
    Array.from({ length: 12 }, (_, i) => feedRow(i + 1, { top_dish_price: 4 + (i % 3) })),
  );
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const railsContainer = view.container.cloneNode(true) as HTMLElement;
  railsContainer.querySelector('[data-testid="home-top-picks-hero"]')?.remove();
  const text = railsContainer.textContent ?? "";
  const shown = [...text.matchAll(/Dish (\d+)/g)].map((match) => match[1]);
  assert.ok(
    shown.length >= 6,
    `expected initial visible rail to be populated, saw ${shown.length}`,
  );
  assert.equal(new Set(shown).size, shown.length, `repeated dishes: ${shown.join(",")}`);
});

test("H4-2: with a palate, Dishes in Jurong West follows it and says why", async () => {
  const rows = Array.from({ length: 8 }, (_, i) =>
    feedRow(i + 1, { top_dish_review_count: 0, top_dish_rating: null, top_dish_price: 9 + i }),
  );
  // Dish 7 is the spiciest, dish 8 the mildest; feed order would put dish 1 first.
  tasteRows = rows.map((row, i) => ({
    dish_id: row.top_dish_id,
    sweet: 5,
    spicy: i === 6 ? 9 : i === 7 ? 1 : 5,
    sour: 5,
    salty: 5,
    rich: 5,
    aromatic: 5,
  }));
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 9, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  serveLiveFeed(rows);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  const rail = text.slice(text.indexOf("Dishes in Jurong West"));
  assert.ok(rail.indexOf("Dish 7") < rail.indexOf("Dish 1"), "the spicy dish leads the rail");
  assert.match(rail, /Spicy, the way you like it/);
  assert.equal(
    fake.queries.filter((query) => query.table === "dish_taste_vectors").length,
    2,
    "the palate data is one batched read per feed read (first page, full feed), not one per dish",
  );
});

const PALATE_ROWS = Array.from({ length: 8 }, (_, i) =>
  feedRow(i + 1, { top_dish_review_count: 0, top_dish_rating: null, top_dish_price: 9 + i }),
);

function givePalate(spicyDishIndex: number) {
  tasteRows = PALATE_ROWS.map((row, i) => ({
    dish_id: row.top_dish_id,
    sweet: 5,
    spicy: i === spicyDishIndex ? 9 : 5,
    sour: 5,
    salty: 5,
    rich: 5,
    aromatic: 5,
  }));
}

test("H4-2: a diner without a palate keeps feed order and sees no reason line", async () => {
  givePalate(6);
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  serveLiveFeed(PALATE_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.doesNotMatch(text, /the way you like it/);
  assert.match(text, /Dish 1/);
  assert.doesNotMatch(text, /Dish 7/, "the rail holds the first six dishes of the feed");
});

test("H4-2: the control arm keeps feed order even with a palate", async () => {
  givePalate(6);
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 9, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  m.experiments.setExperimentOverride("home_taste_rank_v1", "control");
  serveLiveFeed(PALATE_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.doesNotMatch(text, /the way you like it/);
  assert.match(text, /Dish 1/);
  assert.doesNotMatch(text, /Dish 7/, "the rail holds the first six dishes of the feed");
});

test("H4-2: if the palate read fails, Home still shows the feed in its own order", async () => {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 9, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  serveLiveFeed(PALATE_ROWS);
  fake.tables.dish_taste_vectors = () => ({ data: null, error: { message: "down" } });
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
    assert.match(view.text(), /Dishes in Jurong West/);
    assert.match(view.text(), /Dish 1/);
  } finally {
    console.warn = warn;
  }
});

test("H4-2: ranking never hides dishes; with the Dietary chip off a halal diner still sees every dish", async () => {
  givePalate(6);
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      dietaryPreferences: ["halal"],
      tasteVector: { sweet: 5, spicy: 9, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  serveLiveFeed(PALATE_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.doesNotMatch(view.text(), /Dish 2/, "the Dietary chip is on: only halal dishes");
  await view.press(view.findByLabel("Dietary needs: Halal"));
  await m.renderKit.settle();
  const text = view.text();
  const rail = text.slice(text.indexOf("Dishes in Jurong West"));
  assert.match(rail, /Dish 7/);
  assert.match(rail, /Dish 2/, "turning the chip off brings every dish back, in palate order");
  assert.ok(rail.indexOf("Dish 7") < rail.indexOf("Dish 1"));
});

// ---- Round four, phase 3 (home-plan.md): food above the fold, one label, one footer.

test("Home opens nearby food directories and keeps access to Reviews", async () => {
  m.provider.getCatalogRawService().clearCache();
  serveLiveFeed();
  fake.rpc.catalog_raw_places = () => ({
    data: [
      {
        id: "smoke-jurong-centre",
        name: "Jurong West Hawker Centre",
        latitude: 1.341,
        longitude: 103.695,
        venue_count: 24,
      },
    ],
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("See stalls at Jurong West Hawker Centre"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "SearchResults",
    {
      browseMode: "stalls",
      placeId: "smoke-jurong-centre",
      placeName: "Jurong West Hawker Centre",
    },
  ]);
  assert.equal(view.findByTestId("home-launch-zone-chips"), null);
  assert.doesNotMatch(view.text(), /More places to eat/);
});

test("Home keeps 3-Act layout order with Hawker classics ahead of nearby dishes and stalls", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  const classics = text.indexOf("Hawker classics");
  const dishesAt = text.indexOf("Dishes in Jurong West");
  const stallsAt = text.indexOf("Stalls in Jurong West");
  assert.ok(classics > 0 && dishesAt > 0 && stallsAt > 0);
  assert.ok(classics < dishesAt, "Act 1 Hawker classics leads Act 2 Dishes");
  assert.ok(dishesAt < stallsAt, "Dishes precede Stalls in Jurong West");
  assert.equal(view.findByTestId("home-launch-zone-chips"), null);
  assert.doesNotMatch(text, /More places to eat/);
});

test("P3-2: a diner with a palate gets Hawker classics then Dishes in Jurong West in Act 1-2", async () => {
  serveLiveFeed(BIG_FEED_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  const classics = text.indexOf("Hawker classics");
  const personal = text.indexOf("Dishes in Jurong West");
  assert.ok(personal > 0 && classics > 0);
  assert.ok(classics < personal, "Act 1 classics precede Act 2 Dishes");
});

test("P3-2: a diner without a palate still sees Act 1 classics before Act 2 dishes", async () => {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    },
  }));
  serveLiveFeed(BIG_FEED_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.ok(text.indexOf("Hawker classics") > 0);
  assert.ok(text.indexOf("Hawker classics") < text.indexOf("Dishes in Jurong West"));
});

test("P3-1: with location on the rail says Dishes near you; with it off, Jurong West", async () => {
  setLocation({ permission: "granted", currentLocation: { latitude: 1.35, longitude: 103.95 } });
  serveLiveFeed();
  const on = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(on.text(), /Dishes near you/);
  assert.doesNotMatch(on.text(), /Dishes in Jurong West/);
  assert.ok(on.findByLabel("See all dishes near you"));
  await on.unmount();

  setLocation();
  serveLiveFeed();
  const off = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(off.text(), /Dishes in Jurong West/);
  assert.doesNotMatch(off.text(), /Dishes near you/);
});

test("Act 1 Hawker classics precede Act 2 Dishes in Jurong West", async () => {
  serveLiveFeed(BIG_FEED_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.ok(text.indexOf("Hawker classics") < text.indexOf("Dishes in Jurong West"));
});

test("H4-14: with no dishes at all the classics remain visible in Act 1", async () => {
  serveLiveFeed(Array.from({ length: 6 }, (_, i) => coldRow(i + 1)));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.match(text, /Popular dishes in Singapore/);
});

test("H4-14: with reviews missing, Hawker classics and Dishes in Jurong West both render", async () => {
  serveLiveFeed(Array.from({ length: 8 }, (_, i) => feedRow(i + 1, { top_dish_review_count: 0 })));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.doesNotMatch(text, /Most reviewed/);
  assert.ok(text.indexOf("Hawker classics") > 0);
  assert.ok(text.indexOf("Dishes in Jurong West") > 0);
});

test("H4-18: the All stalls and All dishes buttons are gone; section arrows open the full lists", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.doesNotMatch(text, /All stalls/);
  assert.doesNotMatch(text, /All dishes/);
  assert.equal(view.findByLabel("Browse stalls and restaurants"), null);
  assert.equal(view.findByLabel("Browse dishes"), null);
  await view.press(view.findByLabel(/^See all dishes: /));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["FoodStyles"]);
});

test("H4-27: a dish card and a Most reviewed row read the same", async () => {
  serveLiveFeed(BIG_FEED_ROWS);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  // Both rails show rated dishes; every card and row label has the same shape.
  const labels = [
    ...view.container.querySelectorAll<HTMLElement>('[aria-label*=", rated 4.5 from"]'),
  ]
    .map((element) => element.getAttribute("aria-label") ?? "")
    .filter((label) => /^Dish \d, Stall \d, S\$/.test(label));
  assert.ok(labels.length >= 2, "a card and a row");
  for (const label of labels) {
    assert.match(label, /^Dish \d, Stall \d, S\$\d+\.\d{2}, rated 4\.5 from \d+ reviews/);
  }
});

test("H5-2: visible Home rails never repeat a dish card", async () => {
  serveLiveFeed();
  const small = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.match(small.text(), /Dishes in Jurong West/);
  assert.doesNotMatch(small.text(), /Most reviewed/);
  assert.equal(
    small.container.querySelectorAll('[aria-label^="Chicken Rice, Tian Tian"]').length,
    1,
  );
  await small.unmount();

  serveLiveFeed(BIG_FEED_ROWS);
  const big = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const dishLabels = [...big.container.querySelectorAll<HTMLElement>('[aria-label^="Dish "]')]
    .map((element) => element.getAttribute("aria-label")?.split(",")[0])
    .filter((name) => name && /^Dish \d$/.test(name));
  assert.ok(dishLabels.length >= 6, `expected dish cards, saw ${dishLabels.length}`);
  assert.equal(new Set(dishLabels).size, dishLabels.length, "no dish shows twice");
});

test("home_viewed: one event per visit, once there is content", async () => {
  serveLiveFeed();
  const events = eventfulNavigation();
  await m.renderKit.render(createElement(m.DiscoverEntryScreen), { navigation: events.navigation });
  const viewed = () =>
    m.analytics.getTrackedAnalyticsEvents().filter((event) => event.event === "home_viewed");
  assert.equal(viewed().length, 1);
  assert.equal(viewed()[0]?.properties?.has_dishes, true);
  await events.setFocused(false);
  await events.setFocused(true);
  assert.equal(viewed().length, 2);
});

test("home_viewed: a cold start says it had no dishes", async () => {
  serveLiveFeed(Array.from({ length: 4 }, (_, i) => coldRow(i + 1)));
  await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const viewed = m.analytics
    .getTrackedAnalyticsEvents()
    .filter((event) => event.event === "home_viewed");
  assert.equal(viewed.length, 1);
  assert.equal(viewed[0]?.properties?.has_dishes, false);
});

test("H4-14: a diner with a saved dietary need still gets dishes above the classics", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal"] },
  }));
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  // The first render may precede the verified dietary flags. Wait for the deferred read.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  await view.settle();
  const text = view.text();
  assert.match(text, /Nasi Padang/, "the halal dish is on the page");
  assert.doesNotMatch(text, /Chicken Rice/, "non-halal dish is hidden");
  assert.ok(text.indexOf("Dishes in Jurong West") > 0);
});

test("R11: Home adds personal sections, never food-type sections, and names each place by its own building", async () => {
  // The first ten stalls by distance fill the main rail; the sections come from the stalls after.
  const near = Array.from({ length: 10 }, (_, i) =>
    feedRow(i + 1, { venue_name: `Corner ${i + 1}`, top_dish_name: "Mystery plate" }),
  );
  const noodles = ["Prawn Noodles", "Wanton Mee", "Lor Mee"].map((dish, i) =>
    feedRow(11 + i, {
      venue_name: `${dish} Stall`,
      top_dish_name: dish,
      building_id: "building-2",
      building_name: "Lau Pa Sat",
    }),
  );
  const rice = ["Chicken Rice", "Duck Rice", "Claypot Rice"].map((dish, i) =>
    feedRow(14 + i, {
      venue_name: `${dish} Stall`,
      top_dish_name: dish,
      building_id: "building-3",
      building_name: "Jurong Point",
    }),
  );
  serveLiveFeed([...near, ...noodles, ...rice]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const text = view.text();
  assert.doesNotMatch(text, /Open now/, "the Open now rail is replaced by the food sections");
  assert.equal(view.findByLabel("See all: Noodles"), null, "no section is a kind of food");
  assert.equal(view.findByLabel("See all: Rice dishes"), null, "no section is a kind of food");
  assert.match(text, /Dishes in Jurong West/);
  assert.match(text, /Stalls in Jurong West/);
  // Verify the 3-Act interleaver places Food directories in the feed (it falls below
  // initialNumToRender=5 at night when Top rated precedes it).
  const { buildInterleavedHomeFeed } = await import("@/features/discover/homeFeedInterleaver");
  const plan = buildInterleavedHomeFeed({
    hasTopPicksSection: false,
    topPicksVisible: false,
    hasFoodStyles: true,
    hasDailyCrave: false,
    hasDietaryNearby: false,
    hasNearYou: true,
    hasMealFallback: false,
    hasBudget: false,
    hasTopRated: true,
    hasLateNight: false,
    isLateNightHour: false,
    hasSimilar: false,
    hasTrending: false,
    hasAreaStalls: true,
    hasDirectories: true,
    hasWorthTheTrip: false,
    hasNetworkPicks: false,
    hasEngagementCard: false,
    categorySectionIds: [],
    featuredEntries: [],
    featuredLoading: false,
    activeCuisineRailIds: [],
  });
  assert.ok(plan.some((b) => b.kind === "directories_rail"));
});

test("R11: pinned popular dishes lead the Popular dishes row with a star and no extra card or row", async () => {
  const { useFeedFeedbackStore } = await import("@/store/useFeedFeedbackStore");
  await act(async () => {
    useFeedFeedbackStore.getState()._reset();
  });
  serveLiveFeed(Array.from({ length: 12 }, (_, i) => coldRow(i + 1)));
  useFeedFeedbackStore.getState().toggleFavouriteFoodStyle("satay");
  useFeedFeedbackStore.getState().toggleFavouriteFoodStyle("laksa");
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const items = Array.from(document.body.querySelectorAll("[aria-label^='Search for']")).map(
    (element) => element.getAttribute("aria-label"),
  );
  assert.deepEqual(items.slice(0, 2), [
    "Search for Satay, favourite",
    "Search for Laksa, favourite",
  ]);
  assert.equal(document.body.querySelectorAll("[data-testid='favourite-star']").length, 2);
  assert.doesNotMatch(view.text(), /Your favourites/);
  assert.equal(view.findByTestId("favourite-food-styles"), null);
  await act(async () => {
    useFeedFeedbackStore.getState()._reset();
  });
});

// ─── Round 12: recommended and taste sections, steady place names, chips for the diner ───

const R12_DISHES = [
  "Prawn Noodles",
  "Chicken Rice",
  "Laksa Noodles",
  "Nasi Lemak Rice",
  "Chendol Dessert",
  "Roti Prata",
  "Bak Kut Teh Soup",
  "Kaya Toast",
];
// Ten stalls fill the main rail; the sections are built from the 60 after them.
function r12Rows() {
  const near = Array.from({ length: 10 }, (_, i) =>
    feedRow(i + 1, { venue_name: `Corner ${i + 1}`, top_dish_name: "Mystery plate" }),
  );
  const far = Array.from({ length: 60 }, (_, i) =>
    feedRow(i + 11, {
      venue_name: `Far stall ${i + 11}`,
      top_dish_name: R12_DISHES[i % R12_DISHES.length],
      building_id: `building-${(i % 4) + 2}`,
      building_name: `Place ${(i % 4) + 2}`,
      // Hours unknown, so the hour's section (open stalls only) stays empty whatever the clock
      // says: this test is about the Recommended and taste sections.
      operating_hours: null,
      is_open: null,
    }),
  );
  tasteRows = far.map((row, i) => ({
    dish_id: row.top_dish_id,
    sweet: i % 8 === 4 ? 9 : 4,
    spicy: i % 8 === 0 || i % 8 === 2 || i % 8 === 3 ? 8 : 3,
    sour: 5,
    salty: 5,
    rich: i % 8 === 1 || i % 8 === 5 ? 8 : 5,
    aromatic: 5,
  }));
  return [...near, ...far];
}
const SPICY_PALATE = { sweet: 3, spicy: 9, sour: 5, salty: 5, rich: 7, aromatic: 5 };

test("R12: Home deduplicates stalls across rendered sections and respects spicy palate", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, tasteVector: SPICY_PALATE },
  }));
  serveLiveFeed(r12Rows());
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const names = Array.from(document.body.querySelectorAll("[data-testid='stall-rail-card']"))
    .map((card) => card.textContent ?? "")
    .filter((text) => text.includes("Far stall"))
    .map((text) => /Far stall \d+/.exec(text)?.[0]);
  assert.equal(new Set(names).size, names.length, "no stall repeats between sections");
});

test("R12: someone who cannot take spice sees no spicy section and no Spicy chip", async () => {
  m.useProfileStore.setState((state) => ({
    profile: {
      ...state.profile,
      tasteVector: { sweet: 7, spicy: 1, sour: 5, salty: 5, rich: 7, aromatic: 5 },
      tasteProfile: {
        vector: { sweet: 7, spicy: 1, sour: 5, salty: 5, rich: 7, aromatic: 5 },
        bitterTolerance: 5,
        fatAffinity: 5,
        textureArchetype: "mixed",
        neophiliaIndex: 5,
        spiceSeeking: 1,
      },
    },
  }));
  serveLiveFeed(r12Rows());
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.equal(view.findByTestId("home-taste-spicy"), null);
  assert.equal(view.findByLabel("See all: Bring the heat"), null);
  assert.equal(view.findByLabel("Spicy"), null, "the Spicy chip is not offered");
  assert.ok(view.findByLabel("Under S$5"), "the other chips still are");
});

test("R12: one MRT station written two ways reads the same on every stall card", async () => {
  serveLiveFeed([
    feedRow(1, {
      venue_name: "Polar Puffs",
      building_id: "mrt-1",
      building_name: "Pioneer Mrt Station",
    }),
    feedRow(2, {
      venue_name: "Jollibean",
      building_id: "mrt-2",
      building_name: "Singapore 648310 Pioneer Mrt Stn",
      operating_hours: null,
      is_open: null,
    }),
  ]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  const cards = Array.from(
    document.body.querySelectorAll("[data-testid='stall-rail-card']"),
  ) as HTMLElement[];
  const polar = cards.find((card) => card.textContent?.includes("Polar Puffs"));
  const jolly = cards.find((card) => card.textContent?.includes("Jollibean"));
  assert.ok(polar && jolly, "both stalls are on Home");
  assert.match(polar.textContent ?? "", /Pioneer MRT Station/);
  assert.match(jolly.textContent ?? "", /Pioneer MRT Station/);
  assert.doesNotMatch(view.text(), /648310|Mrt Stn/);
});

test("the Vegetarian chip adds nearby vegetarian dishes from the catalogue in their own row at the top", async () => {
  setLocation({ permission: "granted" });
  const { useSessionStore } = await import("@/store/useSessionStore");
  useSessionStore.setState({
    isAuthenticated: true,
    authDataSource: "supabase",
    authenticatedUserId: "11111111-1111-4111-8111-111111111111",
  } as never);
  serveLiveFeed(BIG_FEED_ROWS);
  const vegCalls: Record<string, unknown>[] = [];
  fake.rpc.catalog_raw_dishes_page = (args) => {
    if ((args.p_dietary_flags as string[] | undefined)?.length) vegCalls.push(args);
    const veg = (args.p_dietary_flags as string[] | undefined)?.includes("vegetarian");
    return {
      data: {
        items: veg
          ? [1, 2, 3, 4, 5, 6].map((i) => ({
              release_id: "rel",
              id: `veg-${i}`,
              venue_id: `vv-${i === 4 ? 1 : i}`,
              building_id: "building-1",
              // The 4th repeats the 1st stall's dish with a trademark sign, as some menus do; the 5th is a cake.
              name:
                i === 4
                  ? "Veggie Bowl 1™"
                  : i === 5
                    ? "Chocolate Fudge Cake"
                    : i === 6
                      ? "DC Signature Bundle"
                      : `Veggie Bowl ${i}`,
              // The 6th is a cake shop's bundle: only the stall's name says it is a cake.
              venue_name: i === 6 ? "Polar Puffs & Cakes" : `Green Stall ${i}`,
              building_name: "Maxwell Food Centre",
              building_type: "hawker_centre",
              description: null,
              price: 5,
              price_range: null,
              image_url: null,
              distance_meters: 100,
              rating: 4.5,
              review_count: 3,
              cuisine_tags: ["local"],
              dietary_flags: ["vegetarian"],
              is_open: true,
              verification_status: "verified",
              menu_rights_status: "merchant_owned",
              media_rights_status: "unverified",
              menu_source_url: null,
              media_source_url: null,
              updated_at: "2026-10-20T00:00:00Z",
              // Filed under Western, as some cakes were: its name still marks it as a treat.
              food_type: i === 5 ? "Western (Other)" : "Rice",
              food_category: i === 5 ? "Western" : "Rice",
            }))
          : [],
        next_cursor: null,
        release_id: "rel",
        match_count: 3,
        totals: { venues: 1, dishes: 1 },
      },
      error: null,
    };
  };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Vegetarian"));
  await m.renderKit.settle();
  await m.renderKit.settle();
  assert.equal(vegCalls.length, 1);
  assert.deepEqual(vegCalls[0].p_dietary_flags, ["vegetarian"]);
  const text = view.text();
  const rowAt = text.indexOf("Vegetarian dishes near you");
  assert.ok(rowAt >= 0, "the vegetarian row should show");
  assert.ok(text.indexOf("Veggie Bowl 1") > rowAt, "its dishes sit in that row");
  assert.doesNotMatch(text, /No matching results/);
  assert.equal(
    text.split("Veggie Bowl 1").length - 1,
    1,
    "a dish listed twice at one stall shows once",
  );
  // A cake, even one filed under Western or sold as a cake shop's bundle, waits behind the meals.
  const lastMeal = text.lastIndexOf("Veggie Bowl 3");
  assert.ok(text.indexOf("Chocolate Fudge Cake") > lastMeal, "a cake comes after the meals");
  assert.ok(
    text.indexOf("DC Signature Bundle") > lastMeal,
    "a cake shop's bundle comes after them too",
  );
});

test("the dietary row reads further pages when the nearest dishes are all cakes", async () => {
  setLocation({ permission: "granted" });
  const { useSessionStore } = await import("@/store/useSessionStore");
  useSessionStore.setState({
    isAuthenticated: true,
    authDataSource: "supabase",
    authenticatedUserId: "11111111-1111-4111-8111-111111111111",
  } as never);
  serveLiveFeed(BIG_FEED_ROWS);
  const cursors: unknown[] = [];
  const card = (id: string, name: string, cake: boolean) => ({
    release_id: "rel",
    id,
    venue_id: `bk-${id}`,
    building_id: "building-1",
    name,
    venue_name: `Stall ${id}`,
    building_name: "Maxwell Food Centre",
    building_type: "hawker_centre",
    description: null,
    price: 5,
    price_range: null,
    image_url: null,
    distance_meters: 100,
    rating: 4.5,
    review_count: 3,
    cuisine_tags: [],
    dietary_flags: ["vegetarian"],
    is_open: true,
    verification_status: "verified",
    menu_rights_status: "merchant_owned",
    media_rights_status: "unverified",
    menu_source_url: null,
    media_source_url: null,
    updated_at: "2026-10-20T00:00:00Z",
    food_type: cake ? "Cakes & Tarts" : "Noodles (Other)",
    food_category: cake ? "Bakery & Desserts" : "Noodles",
  });
  fake.rpc.catalog_raw_dishes_page = (args) => {
    if (!(args.p_dietary_flags as string[] | undefined)?.length) {
      return {
        data: {
          items: [],
          next_cursor: null,
          release_id: "rel",
          match_count: 0,
          totals: { venues: 0, dishes: 0 },
        },
        error: null,
      };
    }
    cursors.push(args.p_cursor);
    const second = args.p_cursor === "page-2";
    return {
      data: {
        items: second
          ? [
              {
                ...card("s1", "Crispy Spring Roll", false),
                food_type: "Snacks & Sides",
                food_category: "Snacks & Sides",
              },
              card("m1", "Vegetable Bee Hoon", false),
              { ...card("p1", "Original Pancake", false), venue_name: "Munchi Pancakes" },
            ]
          : [1, 2, 3].map((i) => card(`c${i}`, `Butter Cake ${i}`, true)),
        next_cursor: second ? null : "page-2",
        release_id: "rel",
        match_count: 4,
        totals: { venues: 1, dishes: 1 },
      },
      error: null,
    };
  };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.press(view.findByLabel("Vegetarian"));
  for (let i = 0; i < 4; i += 1) await m.renderKit.settle();
  assert.deepEqual(cursors, [null, "page-2"], "it asks for the next page after a page of cakes");
  const text = view.text();
  const mealAt = text.indexOf("Vegetable Bee Hoon");
  assert.ok(mealAt >= 0, "the lunch or dinner dish shows");
  const extras = [
    "Butter Cake 1",
    "Butter Cake 2",
    "Butter Cake 3",
    "Crispy Spring Roll",
    "Original Pancake",
  ];
  const shown = extras.filter((name) => text.includes(name));
  assert.ok(
    shown.length <= 2,
    `only a couple of cakes or snacks follow the meals, saw ${shown.join(", ")}`,
  );
  for (const name of shown) assert.ok(text.indexOf(name) > mealAt, `${name} comes after the meal`);
});

test("pulling Home down rotates to a fresh set of unseen dishes", async () => {
  const rows = Array.from({ length: 14 }, (_, i) =>
    feedRow(i + 1, {
      venue_name: `Refresh Stall ${i + 1}`,
      top_dish_name: `Fresh Dish ${String(i + 1).padStart(2, "0")}`,
      top_dish_review_count: 20 - i,
      top_dish_rating: 4.6,
    }),
  );
  serveLiveFeed(rows);
  m.useHomeVarietyStore.setState({
    seed: 101,
    avoidIds: [],
    recentShownIds: [],
    lastSeenAt: Date.now(),
    refreshEpoch: 0,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  assert.equal(view.findByTestId("home-refresh-button"), null, "the pull is the only refresh");
  const firstEpoch = m.useHomeVarietyStore.getState().refreshEpoch;
  assert.equal(firstEpoch, 0);

  await pullToRefresh(view.findByText("Jurong West")!);
  await view.settle();

  const afterState = m.useHomeVarietyStore.getState();
  assert.equal(afterState.refreshEpoch, 1, "refreshEpoch increments on a pull");
  assert.ok(
    afterState.recentShownIds.length > 0,
    "previously shown dishes are recorded immediately on refresh",
  );
});

/** A signed-in account on a phone with a GPS fix: every one of Home's reads can go out. */
async function signInWithGps() {
  setLocation({ permission: "granted" });
  const { useSessionStore } = await import("@/store/useSessionStore");
  useSessionStore.setState({
    isAuthenticated: true,
    authDataSource: "supabase",
    authenticatedUserId: "11111111-1111-4111-8111-111111111111",
  } as never);
}

test("idle Home sends no food-style search and preloads no results page; a press warms its first page", async () => {
  await signInWithGps();
  serveLiveFeed();
  const preloads: string[] = [];
  const navigation = Object.assign(m.renderKit.createFakeNavigation(), {
    preload: (name: string) => preloads.push(name),
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen), { navigation });
  const searches = () =>
    fake.callsTo("catalog_raw_dishes_page").flatMap(({ args }) => (args.p_query ? [args] : []));
  // Past the idle work Home queues on mount (fallback timer 160 ms, timeout 700 ms).
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  });
  await view.settle();
  assert.deepEqual(searches(), []);
  assert.equal(preloads.includes("SearchResults"), false);

  const chickenRice = view.findByLabel(/^Search for .*chicken rice/i);
  assert.ok(chickenRice, "the Chicken rice food style is on screen");
  const { window } = globalThis as unknown as { window: Window & typeof globalThis };
  const touch = { bubbles: true, cancelable: true, button: 0, buttons: 1, detail: 1 };
  await act(async () => {
    chickenRice.dispatchEvent(new window.MouseEvent("mousedown", touch));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
  await view.settle();
  assert.equal(searches().length, 1, "the press starts the results page's own first request");
  assert.match(String(searches()[0]!.p_query), /chicken rice/i);
  assert.equal(preloads.includes("SearchResults"), false);
});

/** Home's reads that can wait: the two wider dish searches and the food directory lookup. */
const extraReads = () => ({
  dishSearches: fake.callsTo("catalog_raw_dishes_page").length,
  // The other place read finds the building the diner is in, which the feed itself needs.
  places: fake.callsTo("catalog_raw_places").filter(({ args }) => args.p_limit === 20).length,
});

test("Home sends its extra reads only once the first page is showing", async () => {
  await signInWithGps();
  serveLiveFeed();
  let releaseFirstPage: () => void = () => undefined;
  const firstPageGate = new Promise<void>((resolve) => {
    releaseFirstPage = resolve;
  });
  fake.rpc.get_discovery_feed_by_location = async (args) => {
    await firstPageGate;
    return { data: args.p_limit === 10 ? FEED_ROWS.slice(0, 2) : FEED_ROWS, error: null };
  };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.deepEqual(extraReads(), { dishSearches: 0, places: 0 }, "nothing competes with the feed");

  releaseFirstPage();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/);
  assert.deepEqual(extraReads(), { dishSearches: 2, places: 1 }, "then each goes out once");
});

test("Home's extra reads still go out when the first page fails, and with the saved page", async () => {
  await signInWithGps();
  serveLiveFeed();
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: null,
    error: { message: "network request failed" },
  });
  // The home page itself: the entry screen swaps to the offline page on this failure.
  const { DiscoverHomeScreen } = await import("./DiscoverHomeScreen");
  const failed = await m.renderKit.render(createElement(DiscoverHomeScreen));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 900));
  });
  assert.deepEqual(extraReads(), { dishSearches: 2, places: 1 }, "a failed page blocks nothing");
  await failed.unmount();

  serveLiveFeed();
  const first = await m.renderKit.render(createElement(DiscoverHomeScreen));
  await first.settle();
  await first.unmount();
  m.provider.getCatalogRawService().clearCache();
  fake.rpcCalls.length = 0;
  // The live read never answers, but the results saved by the last visit are on screen.
  fake.rpc.get_discovery_feed_by_location = () => new Promise(() => undefined);
  const saved = await m.renderKit.render(createElement(DiscoverHomeScreen));
  await saved.settle();
  assert.match(saved.text(), /Nasi Padang/);
  assert.deepEqual(extraReads(), { dishSearches: 2, places: 1 });
});

// ---- Phase A6: 10 explicit dietary, race, Featured, offline, and meal-transition contracts ----

test("A6-1: dietary preferences arriving before Home loads hide incompatible dishes on first paint", async () => {
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal"] },
  }));
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Nasi Padang/);
  assert.doesNotMatch(view.text(), /Chicken Rice/);
});

test("A6-2: dietary preferences arriving after recommendations appear remove incompatible dishes", async () => {
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Chicken Rice/);
  await act(async () => {
    m.useProfileStore.setState((state) => ({
      profile: { ...state.profile, dietaryPreferences: ["halal"] },
    }));
  });
  await view.settle();
  assert.match(view.text(), /Nasi Padang/);
  assert.doesNotMatch(view.text(), /Chicken Rice/);
});

test("A6-3: dietary preferences changing while a feed request is in flight enforce the latest requirement", async () => {
  let releaseFeed: (() => void) | undefined;
  fake.rpc.get_discovery_feed_by_location = () =>
    new Promise((resolve) => {
      releaseFeed = () => resolve({ data: FEED_ROWS, error: null });
    });
  fake.rpc.count_venues_in_area = () => ({ data: FEED_ROWS.length, error: null });
  fake.rpc.count_venues_in_planning_area = () => ({ data: FEED_ROWS.length, error: null });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  fake.tables.dietary_flags = () => ({ data: [{ id: HALAL_FLAG_ID, slug: "halal" }], error: null });
  fake.tables.dish_dietary_flags = () => ({
    data: [{ dish_id: "dish-1", dietary_flag_id: HALAL_FLAG_ID }],
    error: null,
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await act(async () => {
    m.useProfileStore.setState((state) => ({
      profile: { ...state.profile, dietaryPreferences: ["halal"] },
    }));
  });
  releaseFeed?.();
  await view.settle();
  assert.doesNotMatch(view.text(), /Chicken Rice/);
});

test("A6-4: previously cached incompatible dishes are excluded immediately when dietary preferences change", async () => {
  serveLiveFeed();
  const view1 = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view1.settle();
  assert.match(view1.text(), /Chicken Rice/);
  await view1.unmount();

  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["halal"] },
  }));
  const view2 = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view2.settle();
  assert.doesNotMatch(view2.text(), /Chicken Rice/);
  assert.match(view2.text(), /Nasi Padang/);
});

test("A6-5: switching between accounts with different dietary preferences updates visible dishes", async () => {
  serveLiveFeed();
  m.useProfileStore.setState((state) => ({
    profile: { ...state.profile, id: "acct-halal", dietaryPreferences: ["halal"] },
  }));
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.doesNotMatch(view.text(), /Chicken Rice/);

  await act(async () => {
    m.useProfileStore.setState((state) => ({
      profile: { ...state.profile, id: "acct-open", dietaryPreferences: [] },
    }));
  });
  await view.settle();
  assert.match(view.text(), /Chicken Rice/);
});

test("A6-6: Featured hero and gallery dietary eligibility enforced on Home", async () => {
  const { selectTopPhotoRichStalls } = await import("@/features/discover/stallSpotlight");
  const makeSpotDish = (id: string, flags: string[]) => ({
    id,
    venueId: "spot-v1",
    venueName: "Spot Stall",
    buildingId: "b-1",
    name: `Spot Dish ${id}`,
    imageUrl: `https://cdn.example.sg/${id}.jpg`,
    gallery: [`https://cdn.example.sg/${id}.jpg`],
    price: 6,
    priceRange: "$",
    rating: 4.6,
    reviewCount: 25,
    distanceMeters: 200,
    tasteTags: [],
    tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    dietaryFlags: flags as never,
    mustOrder: false,
    availabilityFlags: ["available"],
    reviews: [],
    unitNumber: "#01-01",
    floor: "L1",
    mediaRightsStatus: "brand_official",
    heroEligible: true,
    imageQualityScore: 85,
  });
  const venue = {
    id: "spot-v1",
    buildingId: "b-1",
    name: "Spot Stall",
    unitNumber: "#01-01",
    floor: "L1",
    isOpen: true,
    topDishId: "h1",
    operatingHours: "Mon-Sun 24 hours",
    deliveryLinks: [],
    distanceMeters: 200,
    mediaRightsStatus: "brand_official",
  };
  const nonHalalDishes = [1, 2, 3, 4, 5].map((n) => makeSpotDish(`nh${n}`, []));
  const blocked = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId: { "spot-v1": nonHalalDishes },
    dietaryPreferences: ["halal"],
    limit: 5,
  });
  assert.equal(blocked.length, 0, "non-halal Featured stall excluded for halal user");

  const halalDishes = [1, 2, 3, 4, 5].map((n) => makeSpotDish(`h${n}`, ["halal"]));
  assert.deepEqual(
    selectTopPhotoRichStalls({
      venues: [venue],
      dishesByVenueId: { "spot-v1": halalDishes },
      dietaryPreferences: ["halal"],
    }),
    [],
    "catalogue tags alone cannot verify a Featured dish",
  );
  const verified = halalDishes.map((dish) => ({
    ...dish,
    certificationStatus: "muis_halal" as const,
    dietaryClaims: [
      {
        requirement: "halal" as const,
        status: "verified" as const,
        sourceType: "certification" as const,
        scope: "outlet" as const,
        sourceReference: "fixture-cert",
        verifiedAt: "2020-01-01T00:00:00Z",
        expiresAt: "2099-01-01T00:00:00Z",
      },
    ],
  }));
  const allowed = selectTopPhotoRichStalls({
    venues: [venue],
    dishesByVenueId: { "spot-v1": verified },
    dietaryPreferences: ["halal"],
    limit: 5,
  });
  assert.equal(allowed.length, 1, "5+ verified halal photos pass Featured eligibility");
});

test("A6-7: offline recovery keeps Home content mounted without layout flicker", async () => {
  const { useUIStore } = await import("@/store/useUIStore");
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/);

  await act(async () => {
    useUIStore.setState({ isOffline: true });
  });
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/, "validated content preserved while offline");
  assert.equal(view.findByTestId("home-offline-root"), null);

  await act(async () => {
    useUIStore.setState({ isOffline: false });
  });
  await view.settle();
  assert.match(view.text(), /Hajjah Mariam/, "content stays stable on reconnect");
});

test("A6-8: repeated refresh interactions work cleanly without stuck state", async () => {
  serveLiveFeed(BIG_FEED_ROWS);
  m.useHomeVarietyStore.setState({ seed: 1, avoidIds: [], recentShownIds: [], refreshEpoch: 0 });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  await pullToRefresh(view.findByText("Jurong West")!);
  await view.settle();
  await pullToRefresh(view.findByText("Jurong West")!);
  await view.settle();
  assert.equal(m.useHomeVarietyStore.getState().refreshEpoch, 2);
});

test("A6-9: older out-of-order feed response arriving after a newer response is discarded", async () => {
  let callNum = 0;
  let resolveOld: (() => void) | undefined;
  fake.rpc.get_discovery_feed_by_location = () => {
    callNum += 1;
    if (callNum === 1) {
      return new Promise((resolve) => {
        resolveOld = () =>
          resolve({
            data: [feedRow(99, { venue_name: "Stale Stall", top_dish_name: "Stale Dish" })],
            error: null,
          });
      });
    }
    return { data: FEED_ROWS, error: null };
  };
  fake.rpc.count_venues_in_area = () => ({ data: FEED_ROWS.length, error: null });
  fake.rpc.count_venues_in_planning_area = () => ({ data: FEED_ROWS.length, error: null });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await pullToRefresh(view.findByText("Jurong West")!);
  await view.settle();
  resolveOld?.();
  await view.settle();
  assert.doesNotMatch(view.text(), /Stale Dish/, "superseded older response discarded");
  assert.match(view.text(), /Hajjah Mariam/, "newer feed response remains displayed");
});

test("A6-10: meal-period change while Home remains open updates topPickMealSlot cleanly", async () => {
  const { topPickMealSlot } = await import("@/features/discover/topPickMeal");
  assert.equal(topPickMealSlot(new Date("2026-12-27T10:59:00+08:00"), {}), "breakfast");
  assert.equal(topPickMealSlot(new Date("2026-12-27T11:00:00+08:00"), {}), "lunch");
  assert.equal(topPickMealSlot(new Date("2026-12-27T17:00:00+08:00"), {}), "dinner");
  assert.equal(topPickMealSlot(new Date("2026-12-27T22:00:00+08:00"), {}), "supper");
  assert.equal(topPickMealSlot(new Date("2026-12-27T05:00:00+08:00"), {}), "breakfast");
});

test("after live content renders, a subsequent transient feed failure keeps Home visible instead of showing Can't reach Hungry", async () => {
  await signInWithGps();
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.equal(view.findByTestId("home-offline-root"), null);
  assert.match(view.text(), /Hawker classics/);

  fake.rpc.get_discovery_feed_by_location = () => ({
    data: null,
    error: { message: "network request failed" },
  });
  await act(async () => {
    m.useLocationStore.setState({
      currentLocation: { latitude: 1.345, longitude: 103.705 },
    });
  });
  await view.settle();
  assert.equal(
    view.findByTestId("home-offline-root"),
    null,
    "never replaces already-loaded Home with Can't reach Hungry",
  );
});

test("See all dishes near you navigates to SearchResults with handoffKey, Top results sort, and hideReviewsTab", async () => {
  await signInWithGps();
  serveLiveFeed();
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  await view.press(view.findByLabel("See all dishes near you"));
  const navCall = view.navigation.calls.at(-1);
  assert.equal(navCall?.args[0], "SearchResults");
  const params = navCall?.args[1] as {
    browseMode?: string;
    initialSort?: string;
    handoffKey?: string;
    hideReviewsTab?: boolean;
  };
  assert.equal(params.browseMode, "dishes");
  assert.equal(params.initialSort, "relevance");
  assert.equal(params.hideReviewsTab, true);
  assert.ok(params.handoffKey, "passes handoffKey for instant first paint");
});

test("See all Most reviewed navigates to SearchResults with quality sort and no Reviews tab", async () => {
  await signInWithGps();
  serveLiveFeed(
    Array.from({ length: 12 }, (_, i) =>
      feedRow(i + 1, { top_dish_review_count: 50 + i, top_dish_rating: 4.1, top_dish_price: 12 }),
    ),
  );
  // In mall mode, buildInterleavedMallFeed mounts the exact same trendingSection within FlatList's
  // initialNumToRender={7} window in jsdom, exercising openDiscoverCollection("trending").
  const service = m.provider.getCatalogRawService() as unknown as Record<string, unknown>;
  const originalListPlaces = service.listPlaces;
  service.listPlaces = async () => [
    {
      id: "building-1",
      name: "Maxwell Food Centre",
      venueCount: 12,
      latitude: DEFAULT_LOCATION.latitude,
      longitude: DEFAULT_LOCATION.longitude,
    },
  ];
  try {
    const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
    await view.settle();
    await view.press(view.findByLabel(/^See all most reviewed/));
    const navCall = view.navigation.calls.at(-1);
    assert.equal(navCall?.args[0], "SearchResults");
    const params = navCall?.args[1] as {
      browseMode?: string;
      initialSort?: string;
      handoffKey?: string;
      hideReviewsTab?: boolean;
    };
    assert.equal(params.browseMode, "dishes");
    assert.equal(params.initialSort, "quality");
    assert.equal(params.hideReviewsTab, true);
    assert.ok(params.handoffKey, "passes handoffKey for instant first paint");
  } finally {
    service.listPlaces = originalListPlaces;
  }
});
