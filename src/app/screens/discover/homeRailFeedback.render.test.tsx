// What a diner told Hungry (dietary needs, "Not for me", their budget, the area they picked) holds
// on every page of a Home rail and of its See more list, not only on the feed's first dishes.
// Run with `node scripts/test-render.mjs src/app/screens/discover/homeRailFeedback.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, before, beforeEach, mock } from "node:test";
import { act, createElement } from "react";

import { clearCachedDiscoverFeed } from "@/features/discover/feedCache";
import { getRailHandoff } from "@/features/discover/railHandoff";
import { resetSharedReads } from "@/lib/services/supabase/shareInFlight";
import { installFakeSupabase } from "@/test/supabase/appClient";

const { fake } = installFakeSupabase();

type Imports = {
  DiscoverEntryScreen: typeof import("./DiscoverEntryScreen").DiscoverEntryScreen;
  QuickBitesScreen: typeof import("./QuickBitesScreen").QuickBitesScreen;
  provider: typeof import("@/lib/services/serviceProvider");
  useFeedFeedbackStore: typeof import("@/store/useFeedFeedbackStore").useFeedFeedbackStore;
  useLocationStore: typeof import("@/store/useLocationStore").useLocationStore;
  useProfileStore: typeof import("@/store/useProfileStore").useProfileStore;
  useSessionStore: typeof import("@/store/useSessionStore").useSessionStore;
  renderKit: typeof import("@/test/render");
  sessions: typeof import("@/test/render/sessions");
};
let m: Imports;

before(async () => {
  m = {
    DiscoverEntryScreen: (await import("./DiscoverEntryScreen")).DiscoverEntryScreen,
    QuickBitesScreen: (await import("./QuickBitesScreen")).QuickBitesScreen,
    provider: await import("@/lib/services/serviceProvider"),
    useFeedFeedbackStore: (await import("@/store/useFeedFeedbackStore")).useFeedFeedbackStore,
    useLocationStore: (await import("@/store/useLocationStore")).useLocationStore,
    useProfileStore: (await import("@/store/useProfileStore")).useProfileStore,
    useSessionStore: (await import("@/store/useSessionStore")).useSessionStore,
    renderKit: await import("@/test/render"),
    sessions: await import("@/test/render/sessions"),
  };
});

const HERE = { latitude: 1.2813, longitude: 103.8458 };
const HALAL = "flag-halal";

function feedRow(index: number, name: string, overrides: Record<string, unknown> = {}) {
  return {
    venue_id: `venue-${index}`,
    venue_name: `Stall ${index}`,
    venue_logo_url: null,
    building_id: "building-1",
    building_name: "Maxwell Food Centre",
    planning_area: "Downtown Core",
    is_open: true,
    operating_hours: "Mon-Sun 00:00-23:59",
    distance_meters: 120 * index,
    top_dish_id: `dish-${index}`,
    top_dish_name: name,
    top_dish_image: `https://cdn.example.sg/dish-${index}.jpg`,
    top_dish_rating: 4.5,
    top_dish_review_count: 10 + index,
    top_dish_price: 5 + index,
    cuisine_tags: ["chinese"],
    rank_score: 10 - index,
    ...overrides,
  };
}

function catalogRow(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    release_id: "rel",
    id,
    venue_id: `v-${id}`,
    building_id: "building-1",
    name,
    venue_name: `Shop ${id}`,
    building_name: "Maxwell Food Centre",
    building_type: "hawker_centre",
    description: null,
    price: 6,
    price_range: null,
    image_url: null,
    distance_meters: 100,
    rating: 4.6,
    review_count: 12,
    cuisine_tags: ["local"],
    dietary_flags: [],
    is_open: true,
    verification_status: "verified",
    menu_rights_status: "merchant_owned",
    media_rights_status: "unverified",
    menu_source_url: null,
    media_source_url: null,
    updated_at: "2026-10-20T00:00:00Z",
    food_type: "Rice",
    food_category: "Rice",
    ...overrides,
  };
}

/** `halalIds` are the feed dishes whose halal flag the flags read returns. */
function serveFeed(rows: Record<string, unknown>[], halalIds: string[] = []) {
  fake.rpc.get_discovery_feed_by_location = () => ({ data: rows, error: null });
  fake.rpc.count_venues_in_area = () => ({ data: rows.length, error: null });
  fake.rpc.count_venues_in_planning_area = () => ({ data: rows.length, error: null });
  fake.rpc.get_venue_closures = () => ({ data: [], error: null });
  fake.rpc.get_item_details = () => ({ data: [], error: null });
  fake.tables.dish_dietary_flags = () => ({
    data: halalIds.map((dish_id) => ({ dish_id, dietary_flag_id: HALAL })),
    error: null,
  });
  fake.tables.dietary_flags = () => ({ data: [{ id: HALAL, slug: "halal" }], error: null });
  fake.tables.dish_taste_vectors = () => ({ data: [], error: null });
}

function serveCatalog(items: Record<string, unknown>[]) {
  fake.rpc.catalog_raw_dishes_page = () => ({
    data: {
      items,
      next_cursor: null,
      release_id: "rel",
      match_count: items.length,
      totals: { venues: 1, dishes: items.length },
    },
    error: null,
  });
}

function setProfile(patch: Record<string, unknown>) {
  m.useProfileStore.setState((state) => ({ profile: { ...state.profile, ...patch } as never }));
}

const FEED = [feedRow(1, "Nasi Padang"), feedRow(2, "Chicken Rice"), feedRow(3, "Fish Porridge")];

const originalConsoleError = console.error;

beforeEach(async () => {
  resetSharedReads();
  await clearCachedDiscoverFeed();
  await m.sessions.enterScenario("user");
  m.provider.setSupabaseServiceProvider();
  m.provider.getCatalogRawService().clearCache();
  fake.rpcCalls.length = 0;
  fake.queries.length = 0;
  fake.rpc = {};
  fake.tables = {};
  setProfile({ dietaryPreferences: [], favouriteDishIds: [], reviewedDishIds: [] });
  setProfile({ maxDishBudget: undefined });
  m.useSessionStore.setState({
    isAuthenticated: true,
    authDataSource: "supabase",
    authenticatedUserId: "11111111-1111-4111-8111-111111111111",
  } as never);
  m.useProfileStore.setState({ foodHistory: [] });
  m.useLocationStore.setState({
    permission: "granted",
    currentLocation: { latitude: HERE.latitude + 0.0001, longitude: HERE.longitude },
    manualCoordinate: undefined,
    manualLocation: undefined,
    manualPlaceName: undefined,
  });
});

afterEach(async () => {
  await m.renderKit.cleanup();
  await m.renderKit.settle();
  console.error = originalConsoleError;
  m.useProfileStore.setState({ foodHistory: [] });
  m.provider.setMockServiceProvider();
});

const hideDish = (dishId: string) =>
  m.useProfileStore.setState({
    foodHistory: [
      {
        dishId,
        evidence: -4,
        absEvidence: 4,
        lastEventAt: new Date().toISOString(),
        dismissedUntil: new Date(Date.now() + 60_000).toISOString(),
      },
    ],
  });

async function openQuickBites(params: Record<string, unknown> = {}) {
  const view = await m.renderKit.renderScreen(m.QuickBitesScreen as never, {
    name: "QuickBites",
    params: { collection: "quickBites", ...HERE, ...params },
  });
  await view.settle();
  return view;
}

/** Everything the "near you" rail holds, as its See all hands it over. */
async function openNearbyRail(label: string | RegExp = "See all dishes near you") {
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  await view.press(view.findByLabel(label));
  const params = view.navigation.calls.at(-1)?.args[1] as { handoffKey: string };
  return getRailHandoff(params.handoffKey)!.seedBites.map((bite) => bite.dishName);
}

test("See more shows a halal diner the halal dishes, from the feed and from later pages, and no others", async () => {
  serveFeed(FEED, ["dish-1"]);
  serveCatalog([
    catalogRow("c1", "Halal Briyani", { dietary_flags: ["halal"] }),
    catalogRow("c2", "Pork Rib Rice"),
  ]);
  setProfile({ dietaryPreferences: ["halal"] });
  const view = await openQuickBites();
  assert.match(view.text(), /Nasi Padang/);
  assert.match(view.text(), /Halal Briyani/);
  assert.doesNotMatch(view.text(), /Chicken Rice|Fish Porridge|Pork Rib Rice/);
  const reads = fake.callsTo("catalog_raw_dishes_page");
  assert.ok(reads.length > 0);
  for (const read of reads) assert.deepEqual(read.args.p_dietary_flags, ["halal"]);
});

test("See more leaves out a dish marked Not for me, in the feed and on later pages", async () => {
  serveFeed(FEED);
  serveCatalog([catalogRow("c1", "Beef Noodles"), catalogRow("c2", "Duck Rice")]);
  hideDish("c2");
  const view = await openQuickBites();
  assert.match(view.text(), /Beef Noodles/);
  assert.doesNotMatch(view.text(), /Duck Rice/);
});

test("See more names the diner's own budget and keeps every dish within it", async () => {
  serveFeed([
    feedRow(1, "Laksa", { top_dish_price: 11 }),
    feedRow(2, "Crab", { top_dish_price: 40 }),
  ]);
  serveCatalog([catalogRow("c1", "Duck Rice", { price: 12 })]);
  setProfile({ maxDishBudget: 12 });
  const view = await openQuickBites({ collection: "budget" });
  assert.match(view.text(), /Budget up to S\$12/);
  assert.match(view.text(), /Laksa/);
  assert.match(view.text(), /Duck Rice/);
  assert.doesNotMatch(view.text(), /Crab/);
});

test("See more of Top rated needs three reviews on later pages too", async () => {
  serveFeed([]);
  serveCatalog([
    catalogRow("c1", "Loved Laksa", { rating: 4.7, review_count: 9 }),
    catalogRow("c2", "Lone Laksa", { rating: 5, review_count: 1 }),
  ]);
  const view = await openQuickBites({ collection: "editorChoice" });
  assert.match(view.text(), /Loved Laksa/);
  assert.doesNotMatch(view.text(), /Lone Laksa/);
});

test("a later page that fails says so and offers Try again", async () => {
  serveFeed(FEED);
  fake.rpc.catalog_raw_dishes_page = () => ({ data: null, error: { message: "offline" } });
  console.error = () => undefined;
  const view = await openQuickBites();
  assert.match(view.text(), /Couldn't load more dishes/);
  await view.press(view.findByLabel("Show stalls"));
  assert.match(view.text(), /Couldn't load more stalls/);
  serveCatalog([catalogRow("c1", "Beef Noodles")]);
  await view.press(view.findByLabel("Try again"));
  await view.settle();
  assert.match(view.text(), /Shop c1/, "the Stalls tab grows with the page as well");
  assert.doesNotMatch(view.text(), /Couldn't load more/);
});

test("with nothing in the feed the skeleton stays until the first page has answered", async () => {
  serveFeed([]);
  let release: () => void = () => undefined;
  const page = new Promise<void>((resolve) => {
    release = resolve;
  });
  fake.rpc.catalog_raw_dishes_page = async () => {
    await page;
    return { data: { items: [], next_cursor: null, release_id: "rel", totals: {} }, error: null };
  };
  const view = await openQuickBites();
  assert.ok(view.findByLabel("Loading dishes"));
  assert.doesNotMatch(view.text(), /No dishes found nearby/);
  release();
  await view.settle();
  assert.match(view.text(), /No dishes found nearby/);
});

test("Home's catalogue pages keep a halal diner's dishes and drop the rest", async () => {
  serveFeed(FEED, ["dish-1"]);
  serveCatalog([
    catalogRow("c1", "Halal Briyani", { dietary_flags: ["halal"] }),
    catalogRow("c2", "Pork Rib Rice"),
  ]);
  setProfile({ dietaryPreferences: ["halal"] });
  const rail = await openNearbyRail(/^See all dishes near you$/);
  assert.ok(rail.includes("Nasi Padang") && rail.includes("Halal Briyani"), rail.join(", "));
  assert.ok(!rail.includes("Pork Rib Rice") && !rail.includes("Chicken Rice"), rail.join(", "));
});

test("Home's catalogue pages leave out hidden dishes and put muted food at the end", async () => {
  serveFeed(FEED);
  serveCatalog([
    catalogRow("c1", "Curry Laksa", { food_type: "Laksa", rating: 5, review_count: 90 }),
    catalogRow("c2", "Duck Rice"),
    catalogRow("c3", "Beef Noodles"),
  ]);
  hideDish("c2");
  m.useFeedFeedbackStore.setState({
    mutedFoodTypes: [{ foodType: "laksa", until: Date.now() + 60_000 }],
  });
  const rail = await openNearbyRail();
  assert.ok(!rail.includes("Duck Rice"), "a hidden dish does not come back");
  assert.equal(rail.at(-1), "Curry Laksa", rail.join(", "));
  assert.ok(rail.includes("Beef Noodles"));
});

test("dishes in an area picked by hand are not called near you", async () => {
  serveFeed(FEED);
  serveCatalog([]);
  m.useLocationStore.setState({
    manualLocation: "Tampines",
    manualCoordinate: { latitude: 1.3546, longitude: 103.9436 },
  });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Dishes in Tampines/);
  assert.doesNotMatch(view.text(), /Dishes near you|Food directories near you/);
});

test("a food picture searches with the filters that are on now, not those Home opened with", async () => {
  serveFeed([feedRow(1, "Nasi Padang"), feedRow(2, "Chicken Rice", { top_dish_price: 4 })]);
  serveCatalog([]);
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  await view.press(view.findByLabel("Under S$5"));
  await view.settle();
  await view.press(view.findByLabel(/^Search for .*Chicken Rice/));
  const params = view.navigation.calls.at(-1)?.args[1] as { initialFilter?: string };
  assert.match(params.initialFilter ?? "", /Under S\$/);
});

test("Home left open from lunch to dinner names dinner when it is looked at again", async () => {
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-27T12:00:00+08:00") });
  try {
    serveFeed(Array.from({ length: 40 }, (_, i) => feedRow(i + 1, `Chicken Rice ${i + 1}`)));
    serveCatalog([]);
    let isFocused = true;
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const navigation = Object.assign(m.renderKit.createFakeNavigation(), {
      isFocused: () => isFocused,
      addListener: (type: string, listener: (event: unknown) => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(listener);
        listeners.set(type, set);
        return () => set.delete(listener);
      },
    });
    const setFocused = async (next: boolean) => {
      isFocused = next;
      await act(async () => {
        for (const listener of [...(listeners.get(next ? "focus" : "blur") ?? [])]) listener({});
      });
    };
    // The picks card, which names the meal, needs a fresh GPS fix.
    const freshFix = () =>
      m.useLocationStore.setState({ gpsBadgeState: "live", lastLocationFixAt: Date.now() });
    freshFix();
    const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen), { navigation });
    await view.settle();
    assert.match(view.text(), /lunch/i);
    assert.doesNotMatch(view.text(), /dinner/i);
    await setFocused(false);
    mock.timers.setTime(Date.parse("2026-12-27T19:00:00+08:00"));
    await act(async () => freshFix());
    await setFocused(true);
    await view.settle();
    assert.match(view.text(), /dinner/i);
    assert.doesNotMatch(view.text(), /lunch/i);
  } finally {
    mock.timers.reset();
  }
});

test("after a move the last area's food directories are gone at once", async () => {
  serveFeed(FEED);
  serveCatalog([]);
  const service = m.provider.getCatalogRawService();
  let reads = 0;
  service.listPlaces = (request) => {
    if (request.radiusMeters !== 3000) return Promise.resolve([]);
    reads += 1;
    // The second area's places never arrive.
    if (reads > 1) return new Promise(() => undefined);
    return Promise.resolve([{ id: "old", name: "Old Area Market", venueCount: 9 }]);
  };
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  assert.match(view.text(), /Old Area Market/);
  await act(async () => {
    m.useLocationStore.setState({
      manualLocation: "Tampines",
      manualCoordinate: { latitude: 1.3546, longitude: 103.9436 },
    });
  });
  await view.settle();
  assert.ok(reads > 1);
  assert.doesNotMatch(view.text(), /Old Area Market/);
});

test("an area with no stalls says so, also after Try again on a failed page", async () => {
  fake.rpc.get_discovery_feed_by_location = () => ({
    data: null,
    error: { message: "network request failed" },
  });
  console.error = () => undefined;
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await new Promise((resolve) => setTimeout(resolve, 350));
  await view.settle();
  assert.match(view.text(), /Couldn't load Discover/);
  assert.doesNotMatch(view.text(), /No stalls found here/, "a failed read is not an empty area");

  serveFeed([]);
  serveCatalog([]);
  await view.press(view.findByText("Try again"));
  await new Promise((resolve) => setTimeout(resolve, 350));
  await view.settle();
  assert.doesNotMatch(view.text(), /Couldn't load Discover/, "the page does not wait for ever");
  assert.match(view.text(), /No stalls found here/);
  await view.press(view.findByLabel("Choose an area"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "OnboardingStack",
    { screen: "ManualLocationPicker", params: { mode: "settings" } },
  ]);
});

test("See more of Late night eats asks for no extra pages: they carry no opening hours", async () => {
  serveFeed(FEED);
  serveCatalog([catalogRow("c1", "Lunch Only Rice")]);
  const view = await openQuickBites({ collection: "lateNight" });
  assert.match(view.text(), /Nasi Padang/, "a stall open past 10pm is listed");
  assert.doesNotMatch(view.text(), /Lunch Only Rice/);
  assert.equal(fake.callsTo("catalog_raw_dishes_page").length, 0);
});

test("See all keeps the filters that are on, for the stalls and for the dietary dishes", async () => {
  serveFeed(
    FEED.map((row) => ({ ...row, top_dish_price: 4 })),
    ["dish-1", "dish-2", "dish-3"],
  );
  serveCatalog([
    catalogRow("c1", "Halal Briyani", { dietary_flags: ["halal"], price: 4 }),
    catalogRow("c2", "Halal Laksa", { dietary_flags: ["halal"], price: 4 }),
  ]);
  setProfile({ dietaryPreferences: ["halal"], maxDishBudget: undefined });
  const view = await m.renderKit.render(createElement(m.DiscoverEntryScreen));
  await view.settle();
  await view.press(view.findByLabel("Under S$5"));
  await view.settle();
  const opened = async (label: string | RegExp) => {
    await view.press(view.findByLabel(label));
    const params = view.navigation.calls.at(-1)?.args[1] as { initialFilter?: string };
    return params.initialFilter ?? "";
  };
  for (const label of ["See all stalls", /^See all Halal dishes/i]) {
    const filters = (await opened(label)).split(",");
    assert.ok(filters.includes("Halal"), `${label} keeps Halal`);
    assert.ok(
      filters.some((filter) => filter.startsWith("Under S$")),
      `${label} keeps the price chip`,
    );
  }
});
