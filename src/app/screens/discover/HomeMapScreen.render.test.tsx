// The Discover map's own controls and sheet, with a stubbed catalog read.
// Run with `node scripts/test-render.mjs src/app/screens/discover/HomeMapScreen.render.test.tsx`.
import assert from "node:assert/strict";
import fs from "node:fs";
import test, { afterEach, beforeEach } from "node:test";

import { HomeMapScreen } from "@/app/screens/discover/HomeMapScreen";
import { clearExperimentOverrides, setExperimentOverride } from "@/lib/experiments/experiments";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import { getCatalogRawService, getHungryService } from "@/lib/services/serviceProvider";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { useUIStore } from "@/store/useUIStore";
import { useLocationStore } from "@/store/useLocationStore";
import { cleanup, createFakeNavigation, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

// The services are rebuilt when a scenario starts, so they are read after enterScenario.
let catalog = getCatalogRawService();
let originals = { ...catalog };
let discovery = getHungryService().discovery;
let originalGetVenuesByIds = discovery.getVenuesByIds;

const noFilters = {
  nearMe: false,
  topRated: false,
  trendingOnly: false,
  mallOnly: false,
  openNow: false,
};

const card = {
  id: "venue-1",
  buildingId: "b",
  name: "Tian Tian Chicken Rice",
  buildingName: "Maxwell Food Centre",
  // 120 m north of the diner below; distances come from these coordinates, never the read.
  latitude: 1.353179,
  longitude: 103.8198,
  distanceMeters: 999,
  menuCount: 4,
  representativeDish: { id: "d", name: "Chicken Rice", price: 5.5, verificationStatus: "verified" },
  verificationStatus: "verified",
  menuRightsStatus: "licensed",
  mediaRightsStatus: "licensed",
};

beforeEach(async () => {
  await enterScenario("user");
  catalog = getCatalogRawService();
  originals = { ...catalog };
  discovery = getHungryService().discovery;
  originalGetVenuesByIds = discovery.getVenuesByIds;
  useLocationStore.setState({
    permission: "granted",
    currentLocation: { latitude: 1.3521, longitude: 103.8198 },
  });
  catalog.getMapViewport = (async () => ({ releaseId: "r", items: [] })) as never;
  catalog.listVenues = (async () => ({ releaseId: "r", items: [card] })) as never;
});

const originalGrant = useLocationStore.getState().grantLocation;

afterEach(async () => {
  await cleanup();
  clearExperimentOverrides();
  Object.assign(catalog, originals);
  discovery.getVenuesByIds = originalGetVenuesByIds;
  useDiscoveryStore.setState({ mapFilters: noFilters });
  useLocationStore.setState({ grantLocation: originalGrant });
});

// The catalog read waits out the pan debounce (350 ms) before it starts.
const settleCatalogRead = async (view: { settle: () => Promise<void> }) => {
  await new Promise((resolve) => setTimeout(resolve, 420));
  await view.settle();
};

const renderMap = (navigation = createFakeNavigation()) =>
  renderScreen(HomeMapScreen as never, { name: "HomeMap", navigation });

test("MD-M5 the map has a back button that returns to Discover", async () => {
  const navigation = createFakeNavigation();
  const view = await renderMap(navigation);
  await view.press(view.findByLabel("Go back"));
  assert.equal(navigation.calls.at(-1)?.method, "popTo");
});

test("MD-M4 the sheet counts its places and one Cards / List switch drives it", async () => {
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /1 place here/);
  await view.press(view.findByLabel("Show list in the sheet"));
  assert.match(view.text(), /1 place here/);
  assert.ok(view.findByLabel(/^Open Tian Tian Chicken Rice/));
  await view.press(view.findByLabel("Show cards in the sheet"));
  assert.ok(view.findByLabel(/^Open Tian Tian Chicken Rice/));
});

test("a full read says there are more places than it counted", async () => {
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: Array.from({ length: 24 }, (_, index) => ({ ...card, id: `v${index}` })),
  })) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /24\+ places here/);
});

test("MD-M2 the map floats one button; the pin colours are in the Place type menu", async () => {
  const view = await renderMap();
  assert.equal(view.findByLabel("Show map legend"), null);
  assert.equal(view.findByLabel("List view"), null, "the back button is the way to the list");
  assert.ok(view.findByLabel("Recenter map on your location"));
  await view.press(view.findByLabel("Place type"));
  assert.ok(view.findByTestId("pin-colour-hawker_centre"));
});

test("MD-M1 the carousel sheet is tall enough for a whole card", () => {
  const src = fs.readFileSync("src/app/screens/discover/HomeMapScreen.tsx", "utf8");
  const num = (name: string) => Number(new RegExp(`const ${name} = (\\d+)`).exec(src)?.[1]);
  // Name line 20, two detail lines 16, 2 between them, 8 padding above and below.
  assert.match(src, /const CARD_TEXT_PADDING = 8;/);
  assert.match(src, /const CARD_TEXT_HEIGHT = CARD_TEXT_PADDING \* 2 \+ 20 \+ 16 \* 2 \+ 2 \* 2;/);
  assert.match(
    src,
    /CAROUSEL_CONTENT_HEIGHT =\s*SHEET_CARD_TOP_PADDING \+ CARD_IMAGE_HEIGHT \+ CARD_TEXT_HEIGHT \+ CARD_BORDER_ALLOWANCE/,
  );
  assert.match(src, /CAROUSEL_BASE_HEIGHT = SHEET_HEADER_HEIGHT \+ CAROUSEL_CONTENT_HEIGHT/);
  assert.match(src, /height: CAROUSEL_CONTENT_HEIGHT \+ insets\.bottom/);
  // A big photo, and room between the Cards / List switch and the first card.
  assert.ok(num("CARD_IMAGE_HEIGHT") === 156 && num("SHEET_HEADER_HEIGHT") === 48);
  assert.ok(num("SHEET_CARD_TOP_PADDING") >= 12);
});

test("MD-M3 with no location the map asks for it, and the recentre button asks for the device location", async () => {
  useLocationStore.setState({ permission: "unknown", manualCoordinate: undefined });
  let asked = 0;
  useLocationStore.setState({
    grantLocation: async () => {
      asked += 1;
      return false;
    },
  });
  const navigation = createFakeNavigation();
  const view = await renderMap(navigation);
  assert.ok(view.findByTestId("location-gate"));
  assert.match(view.text(), /Location is off/);

  // The gate's own button and the floating recentre button share the label; the recentre one is last.
  const buttons = view.container.querySelectorAll<HTMLElement>('[aria-label="Use my location"]');
  assert.equal(buttons.length, 2);
  await view.press(buttons[1]);
  await view.settle();
  assert.equal(asked, 1, "the recentre button asks for the device location");
  assert.ok(
    !navigation.calls.some((call) => call.args[0] === "OnboardingStack"),
    "a refusal does not open an area search",
  );
});

test("the search field is on the map from the start, with no icon to tap", async () => {
  const view = await renderMap();
  const field = view.findByLabel("Search dishes or stalls");
  assert.ok(field, "the search field is there before anything is tapped");
  assert.equal(field.tagName, "INPUT");
  assert.equal(field.getAttribute("placeholder"), "Search dishes or stalls");
  assert.equal(view.findByLabel("Clear search"), null, "no clear button while it is empty");
  await view.type(field, "laksa");
  assert.ok(view.findByLabel("Clear search"), "typing shows the clear button");
});

test("with a location the map shows no location prompt", async () => {
  const view = await renderMap();
  assert.equal(view.findByTestId("location-gate"), null);
});

const openStall = {
  id: "venue-1",
  buildingId: "b",
  name: "Tian Tian Chicken Rice",
  unitNumber: "01-10",
  floor: "L1",
  isOpen: true,
  topDishId: "",
  operatingHours: "Daily 12am-11:59pm",
  deliveryLinks: [],
};

test("MD-M9 and M11 a card shows rating and open state, and a screen reader hears all of it", async () => {
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: [{ ...card, qualityRating: 4.6, qualityReviewCount: 23 }],
  })) as never;
  discovery.getVenuesByIds = (async () => [openStall]) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  // Name and rating, then hours and distance, then where it is.
  assert.match(
    view.text(),
    /Tian Tian Chicken Rice4\.6 \(23\)Open · Closes 11:59pm · 120 mMaxwell Food Centre/,
  );
  assert.ok(
    view.findByLabel(
      "Open Tian Tian Chicken Rice. Rated 4.6 from 23 reviews. Open · Closes 11:59pm · 120 m · Maxwell Food Centre",
    ),
    "the card's label carries the rating, hours, distance and place",
  );
});

test("round six: without the diner's location a card shows no distance, even one the read sent", async () => {
  useLocationStore.setState({ permission: "unknown", manualCoordinate: undefined });
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /Tian Tian Chicken Rice/);
  assert.doesNotMatch(view.text(), /999 m|120 m/);
});

test("MD-M9 a failed hours read leaves the word out and the card in place", async () => {
  discovery.getVenuesByIds = (async () => {
    throw new Error("offline");
  }) as never;
  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    const view = await renderMap();
    await settleCatalogRead(view);
    assert.match(view.text(), /120 mMaxwell Food Centre/);
    assert.doesNotMatch(view.text(), /Closed ·|Open · /);
  } finally {
    console.error = originalConsoleError;
  }
});

test("map_card_rich_v1 is concluded: every diner sees the rating and hours on the card", async () => {
  setExperimentOverride("map_card_rich_v1", "control");
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: [{ ...card, qualityRating: 4.6, qualityReviewCount: 23 }],
  })) as never;
  discovery.getVenuesByIds = (async () => [openStall]) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /4\.6 \(23\)/);
  assert.match(view.text(), /Open · Closes 11:59pm/);
});

test("map_default_sheet_v1: the list arm opens the map on the list", async () => {
  setExperimentOverride("map_default_sheet_v1", "list");
  const view = await renderMap();
  await view.settle();
  assert.equal(view.findByLabel("Show list in the sheet")?.getAttribute("aria-checked"), "true");
});

test("MD-M8 a stall with no menu shows no '0 dishes' line", async () => {
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: [{ ...card, menuCount: 0, representativeDish: undefined }],
  })) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.doesNotMatch(view.text(), /0 dishes/);
});

test("MD-M12 a full set of pins says to zoom in", async () => {
  const pins = Array.from({ length: 151 }, (_, index) => ({
    kind: "venue",
    id: `p${index}`,
    label: `Stall ${index}`,
    latitude: 1.28 + index * 0.0001,
    longitude: 103.84,
    buildingType: "hawker_centre",
  }));
  catalog.getMapViewport = (async () => ({ releaseId: "r", items: pins })) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /Zoom in to see all places/);
});

test("MD-M10 the first load is quiet, then shows cards on their way, and is never called empty", async () => {
  let release: (() => void) | undefined;
  catalog.getMapViewport = (() =>
    new Promise((resolve) => {
      release = () => resolve({ releaseId: "r", items: [] });
    })) as never;
  catalog.listVenues = (async () => ({ releaseId: "r", items: [] })) as never;
  const view = await renderMap();
  await new Promise((resolve) => setTimeout(resolve, 380));
  await view.settle();
  assert.equal(
    view.findByLabel("Loading places"),
    null,
    "the read has been going for under 400 ms",
  );
  assert.doesNotMatch(view.text(), /No places here/);
  await new Promise((resolve) => setTimeout(resolve, 450));
  await view.settle();
  assert.ok(view.findByLabel("Loading places"));
  assert.doesNotMatch(view.text(), /No places here/);
  release?.();
  await view.settle();
  assert.equal(view.findByLabel("Loading places"), null);
  assert.match(view.text(), /No places here/);
  assert.ok(view.findByText("Zoom out"));
  assert.equal(view.findByLabel("Show list in the sheet"), null, "nothing to switch between");
});

test("a failed first read says so in the sheet, and Try again reads again", async () => {
  let reads = 0;
  catalog.getMapViewport = (async () => {
    reads += 1;
    if (reads === 1) throw new Error("offline");
    return { releaseId: "r", items: [] };
  }) as never;
  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    const view = await renderMap();
    await settleCatalogRead(view);
    assert.match(view.text(), /Couldn't load places/);
    assert.doesNotMatch(view.text(), /Tap to retry/, "said once, not twice");
    await view.press(view.findByLabel("Try again"));
    await settleCatalogRead(view);
    assert.match(view.text(), /1 place here/);
  } finally {
    console.error = originalConsoleError;
  }
});

test("MD-M7 Top rated with nothing rated says why the map is empty", async () => {
  useDiscoveryStore.setState({ mapFilters: { ...noFilters, topRated: true } });
  catalog.listVenues = (async () => ({ releaseId: "r", items: [] })) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /No top rated places here yet/);
  await view.press(view.findByText("Show all places"));
  assert.equal(useDiscoveryStore.getState().mapFilters.topRated, false);
});

test("MD-A2 opening a card is counted, with its position and the sheet mode", async () => {
  clearTrackedAnalyticsEvents();
  const navigation = createFakeNavigation();
  const view = await renderMap(navigation);
  await settleCatalogRead(view);
  await view.press(view.findByLabel(/^Open Tian Tian Chicken Rice/));
  const opened = getTrackedAnalyticsEvents().filter((record) => record.event === "map_card_opened");
  assert.equal(opened.length, 1);
  assert.deepEqual(opened[0].properties, { position: 0, mode: "carousel" });
  assert.equal(navigation.calls.at(-1)?.method, "navigate");
});

test("MD-M11 the sheet handle can be moved without a drag", async () => {
  const view = await renderMap();
  const handle = view.findByLabel("Places sheet");
  assert.ok(handle, "the handle is reachable");
  assert.equal(handle.getAttribute("role"), "slider");
});

test("R5-12 Open now is the first chip and keeps only the stalls whose hours say open", async () => {
  const closedCard = { ...card, id: "venue-2", name: "Closed Kopitiam" };
  catalog.listVenues = (async () => ({ releaseId: "r", items: [card, closedCard] })) as never;
  discovery.getVenuesByIds = (async () => [
    openStall,
    { ...openStall, id: "venue-2", name: "Closed Kopitiam", isOpen: false },
  ]) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /Tian Tian Chicken Rice/);
  assert.match(view.text(), /Closed Kopitiam/);
  assert.match(view.text(), /Open nowNear me|Open nowHawker/, "Open now leads the chip row");

  await view.press(view.findByLabel("Open now"));
  await view.settle();
  assert.match(view.text(), /Tian Tian Chicken Rice/);
  assert.doesNotMatch(view.text(), /Closed Kopitiam/);
});

test("R5-12 Open now says why the map is empty when nothing is open", async () => {
  discovery.getVenuesByIds = (async () => [{ ...openStall, isOpen: false }]) as never;
  useDiscoveryStore.setState({ mapFilters: { ...noFilters, openNow: true } });
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /Nothing open here right now/);
});

test("R5-12 a failed hours read leaves Open now showing every stall", async () => {
  discovery.getVenuesByIds = (async () => {
    throw new Error("offline");
  }) as never;
  useDiscoveryStore.setState({ mapFilters: { ...noFilters, openNow: true } });
  const originalConsoleError = console.error;
  console.error = () => undefined;
  try {
    const view = await renderMap();
    await settleCatalogRead(view);
    assert.match(view.text(), /Tian Tian Chicken Rice/);
    assert.doesNotMatch(view.text(), /Nothing open here/);
    assert.equal(
      useUIStore.getState().toast?.message,
      "Couldn't check opening hours, so all places are shown.",
    );
  } finally {
    console.error = originalConsoleError;
  }
});

test("R5-1 a card with no photo shows the designed state, not 'Image unavailable'", async () => {
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.ok(view.findByLabel("Tian Tian Chicken Rice, no photo yet"));
  assert.doesNotMatch(view.text(), /Image unavailable/);
});

test("R5-13 the card rating is a star symbol beside the number, not a text glyph", async () => {
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: [{ ...card, qualityRating: 4.6, qualityReviewCount: 23 }],
  })) as never;
  discovery.getVenuesByIds = (async () => [openStall]) as never;
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.doesNotMatch(view.text(), /★/);
  assert.equal(view.container.querySelectorAll('[data-stub="lucide-react-native.Star"]').length, 1);
});

test("R5-2 the sheet is a bottom sheet with detents, not a hand-rolled PanResponder", () => {
  const src = fs.readFileSync("src/app/screens/discover/HomeMapScreen.tsx", "utf8");
  assert.match(src, /from "@gorhom\/bottom-sheet"/);
  assert.match(src, /snapPoints=\{snapPoints\}/);
  assert.match(src, /animatedPosition=\{sheetPosition\}/);
  assert.doesNotMatch(src, /Animated\.spring|Animated\.Value|useNativeDriver/);
  // No swipe-back handler: a pan to the left side of the map must never close the map.
  assert.doesNotMatch(src, /PanResponder/);
});

test("Open now never says nothing is open when only the first places were checked", async () => {
  const cards = Array.from({ length: 24 }, (_, index) => ({ ...card, id: `v${index}` }));
  catalog.listVenues = (async () => ({ releaseId: "r", items: cards })) as never;
  discovery.getVenuesByIds = (async () =>
    cards.map(({ id }) => ({ ...openStall, id, isOpen: false }))) as never;
  useDiscoveryStore.setState({ mapFilters: { ...noFilters, openNow: true } });
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.doesNotMatch(view.text(), /Nothing open here/);
  assert.match(view.text(), /The first 24 places are not open now/);
  assert.match(view.text(), /Zoom in to check a smaller area/);
});

test("Top rated leaves out cards below 4.4 or with too few reviews when zoomed out", async () => {
  catalog.listVenues = (async () => ({
    releaseId: "r",
    items: [
      { ...card, id: "good", name: "Rated Stall", qualityRating: 4.6, qualityReviewCount: 23 },
      { ...card, id: "low", name: "Low Stall", qualityRating: 4.1, qualityReviewCount: 90 },
      { ...card, id: "one", name: "One Review Stall", qualityRating: 5, qualityReviewCount: 1 },
    ],
  })) as never;
  catalog.getMapViewport = (async () => ({
    releaseId: "r",
    items: ["good", "low", "one"].map((id, index) => ({
      kind: "venue",
      id,
      label: id,
      latitude: 1.35 + index * 0.001,
      longitude: 103.82,
    })),
  })) as never;
  useDiscoveryStore.setState({ mapFilters: { ...noFilters, topRated: true } });
  const view = await renderMap();
  await settleCatalogRead(view);
  assert.match(view.text(), /Rated Stall/);
  assert.doesNotMatch(view.text(), /Low Stall|One Review Stall/);
});

test("a location fix that fails with access on does not send the diner to Settings", async () => {
  useLocationStore.setState({ permission: "unknown", manualCoordinate: undefined });
  const tapWith = async (permission: "granted" | "denied") => {
    useLocationStore.setState({
      permission: "unknown",
      grantLocation: async () => {
        useLocationStore.setState({ permission });
        return false;
      },
    });
    const view = await renderMap();
    // The recentre button is the last with this label (the location gate has its own).
    const buttons = view.container.querySelectorAll<HTMLElement>('[aria-label="Use my location"]');
    await view.press(buttons[buttons.length - 1]);
    await view.settle();
    const message = useUIStore.getState().toast?.message ?? "";
    await cleanup();
    return message;
  };
  assert.equal(await tapWith("granted"), "Couldn't find your location. Try again.");
  assert.match(await tapWith("denied"), /Turn it on in Settings/);
});
