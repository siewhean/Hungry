// The Wheel's lobby, add sheet, result card and home, clicked through with a controlled search.
// Run with `node scripts/test-render.mjs src/app/screens/wheel/wheel.render.test.tsx`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach, beforeEach } from "node:test";
import { Alert, Linking } from "react-native";

import { WheelEntryAddSheet } from "@/app/screens/wheel/WheelEntryAddSheet";
import { WheelHomeScreen } from "@/app/screens/wheel/WheelHomeScreen";
import { WheelLobbyScreen } from "@/app/screens/wheel/WheelLobbyScreen";
import { WheelResultModal } from "@/app/screens/wheel/WheelResultModal";
import { WheelSpinScreen } from "@/app/screens/wheel/WheelSpinScreen";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import { clearExperimentOverrides, setExperimentOverride } from "@/lib/experiments/experiments";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useUIStore } from "@/store/useUIStore";
import { createWheelStore, selectSpinEntries, useWheelStore } from "@/store/useWheelStore";
import { cleanup, createFakeNavigation, renderScreen, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DishDetail, SearchFilters } from "@/types/domain";
import { act, createElement } from "react";

const HERE = { latitude: 1.3521, longitude: 103.8198 };

function dish(id: string, venueId: string, distanceMeters: number): DishDetail {
  return {
    id,
    venueId,
    buildingId: "b",
    venueName: `Stall ${venueId}`,
    unitNumber: "01-01",
    floor: "L1",
    name: id,
    imageUrl: "",
    distanceMeters,
    rating: 4.5,
    reviewCount: 10,
    price: 5,
    priceRange: "$",
    tasteTags: [],
    tasteVector: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    dietaryFlags: [],
    gallery: [],
    mustOrder: false,
    availabilityFlags: [],
    reviews: [],
  } as DishDetail;
}

const discovery = getHungryService().discovery;
const originals = {
  searchDishes: discovery.searchDishes,
  getVenuesByIds: discovery.getVenuesByIds,
  getSavedDishCards: discovery.getSavedDishCards,
  searchVenuesByLocation: discovery.searchVenuesByLocation,
};
let searchCalls: SearchFilters[] = [];

function serve(dishes: DishDetail[] | Error) {
  searchCalls = [];
  discovery.searchDishes = (async (filters: SearchFilters) => {
    searchCalls.push(filters);
    if (dishes instanceof Error) throw dishes;
    return dishes.map((item) => ({ dish: item, score: 1 }));
  }) as typeof discovery.searchDishes;
  discovery.getVenuesByIds = (async (ids: string[]) =>
    ids.map((id) => ({
      id,
      buildingId: "b",
      name: `Venue ${id}`,
      unitNumber: "01-01",
      floor: "L1",
      isOpen: true,
      topDishId: "",
      operatingHours: "Daily 12am-11:59pm",
      deliveryLinks: [],
    }))) as typeof discovery.getVenuesByIds;
}

const events = (name: string) =>
  getTrackedAnalyticsEvents().filter((record) => record.event === name);

/** reportError logs to the console in development; this collects the contexts. */
function captureReports() {
  const reported: { action?: string; screen?: string }[] = [];
  const originalConsoleError = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") reported.push(args[2] as { action?: string });
  };
  restores.push(() => {
    console.error = originalConsoleError;
    globals.__DEV__ = previousDev;
  });
  return reported;
}

const restores: (() => void)[] = [];

async function startWheel() {
  useWheelStore.getState().reset();
  return useWheelStore.getState().createParty("classic", "manual");
}

beforeEach(async () => {
  await enterScenario("guest");
  useLocationStore.setState({ permission: "granted", currentLocation: HERE });
  clearTrackedAnalyticsEvents();
});

afterEach(async () => {
  await cleanup();
  Object.assign(discovery, originals);
  useWheelStore.getState().reset();
  clearExperimentOverrides();
  while (restores.length) restores.pop()?.();
});

const renderLobby = async (party: { id: string }) =>
  renderScreen(WheelLobbyScreen as never, {
    name: "WheelLobby",
    params: { partyId: party.id },
  });

test("MD-W2 a new wheel starts with the four nearest open stalls", async () => {
  serve([
    dish("d1", "v1", 300),
    dish("d2", "v2", 100),
    dish("d3", "v3", 200),
    dish("d4", "v4", 400),
    dish("d5", "v5", 500),
  ]);
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  const labels = useWheelStore.getState().entries.map((entry) => entry.label);
  assert.deepEqual(labels, ["Venue v2", "Venue v3", "Venue v1", "Venue v4"]);
  assert.match(view.text(), /We added 4 open stalls near you/);
  assert.equal(searchCalls[0].radius, 1500);
  assert.equal(events("wheel_prefilled")[0]?.properties?.count, 4);
  assert.ok(
    events("wheel_option_added").every((event) => event.properties?.source === "prefill"),
    "the app's own adds are not counted as the diner's picks",
  );
});

test("MD-W2 when no stall near the diner is open the empty wheel says so", async () => {
  serve([]);
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  assert.equal(useWheelStore.getState().entries.length, 0);
  assert.match(view.text(), /No stalls near you are open right now/);
});

test("wheel_prefill_v1: the control arm starts with an empty wheel and searches for nothing", async () => {
  setExperimentOverride("wheel_prefill_v1", "control");
  serve([dish("d1", "v1", 100)]);
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  assert.equal(searchCalls.length, 0);
  assert.equal(useWheelStore.getState().entries.length, 0);
  assert.equal(events("wheel_prefilled").length, 0);
});

test("MD-W2 a wheel that already has a stall, or a guessed location, is not prefilled", async () => {
  serve([dish("d1", "v1", 100)]);
  useLocationStore.setState({ permission: "denied", currentLocation: undefined });
  const guessed = await startWheel();
  const view = await renderLobby(guessed);
  await view.settle();
  assert.equal(searchCalls.length, 0, "no search from a guessed location");
  assert.equal(useWheelStore.getState().entries.length, 0);
  assert.match(view.text(), /The wheel is empty/);
});

test("MD-W2 a failed prefill is reported and leaves an empty wheel to fill by hand", async () => {
  const reported = captureReports();
  serve(new Error("search down"));
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  assert.ok(reported.some((report) => report.action === "prefill"));
  assert.match(view.text(), /The wheel is empty/);
});

test("the lobby is titled Hungry Wheel (party: Party lobby) with a plain Spin button and no Close wheel link", async () => {
  useLocationStore.setState({ permission: "denied", currentLocation: undefined });
  serve([]);
  const party = await startWheel();
  const view = await renderLobby(party);
  assert.ok(view.findByText("Spin"));
  assert.match(view.text(), /Party lobby/, "party builds keep their own title");
  const lobby = readFileSync("src/app/screens/wheel/WheelLobbyScreen.tsx", "utf8");
  assert.match(lobby, /PARTY_ENABLED \? "Party lobby" : "Hungry Wheel"/);
  assert.doesNotMatch(view.text(), /Add places, then spin|Close wheel|Your wheel|Add two to spin/);
  useWheelStore.getState().addEntry("v1", "b", "One", "");
  await view.settle();
  useWheelStore.getState().addEntry("v2", "b", "Two", "");
  await view.settle();
  assert.ok(view.findByText("Spin"));
});

test("the fixed Wheel lobby pages through options while keeping Spin and Add option available", async () => {
  useLocationStore.setState({ permission: "denied", currentLocation: undefined });
  const party = await startWheel();
  const wheel = useWheelStore.getState();
  for (const id of ["one", "two", "three", "four", "five"]) {
    wheel.addEntry(id, "b", `Stall ${id}`, "");
  }
  const view = await renderLobby(party);
  assert.ok(view.findByLabel("Remove Stall one from the wheel"));
  assert.equal(view.findByLabel("Remove Stall five from the wheel"), null);

  await view.press(view.findByLabel("Next wheel options"));
  assert.ok(view.findByLabel("Remove Stall five from the wheel"));
  assert.ok(view.findByLabel("Spin"));
  assert.ok(view.findByLabel("Add option"));

  await view.press(view.findByLabel("Previous wheel options"));
  assert.ok(view.findByLabel("Remove Stall one from the wheel"));
});

test("MD-W2 the add sheet stays open after an add and counts what is on the wheel", async () => {
  await startWheel();
  let closed = 0;
  const view = await render(
    createElement(WheelEntryAddSheet as never, {
      visible: true,
      onClose: () => {
        closed += 1;
      },
    }),
  );
  assert.match(view.text(), /0 on the wheel/);
  await view.press(view.findByText("Surprise"));
  await view.press(view.findByLabel(/Pick a random stall/));
  assert.equal(closed, 0, "the sheet stays open");
  assert.equal(useWheelStore.getState().entries.length, 1);
  assert.match(view.text(), /Added .+ · 1 on the wheel/);
  await view.press(view.findByLabel("Done adding options"));
  assert.equal(closed, 1);
});

test("MD-W6 Browse opens on a category instead of asking for one", async () => {
  await startWheel();
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  await view.press(view.findByText("Browse"));
  assert.doesNotMatch(view.text(), /Pick a category above/);
});

test("MD-W3 the winner card shows the building and distance, and Directions opens Maps", async () => {
  const repository = getDataRepository();
  const venue = repository.getVenueById(repository.listPopularNearby()[0].venueId)!;
  const building = repository
    .listBuildings()
    .find((candidate) => candidate.id === venue.buildingId)!;
  useLocationStore.setState({ permission: "granted", currentLocation: HERE });
  useWheelStore.setState({
    entries: [
      {
        id: "entry-1",
        partyId: "p1",
        addedByMemberId: "m1",
        venueId: venue.id,
        buildingId: venue.buildingId,
        label: venue.name,
        imageUrl: "",
        isEliminated: false,
        position: 0,
        addedAt: new Date().toISOString(),
      },
    ],
  });
  const opened: string[] = [];
  const originalOpenUrl = Linking.openURL;
  Linking.openURL = (async (url: string) => {
    opened.push(url);
    return true;
  }) as typeof Linking.openURL;
  restores.push(() => {
    Linking.openURL = originalOpenUrl;
  });
  const view = await renderScreen(WheelResultModal as never, {
    name: "WheelResult",
    params: { winnerEntryId: "entry-1" },
  });
  await view.settle();
  assert.ok(building.name, "the mock stall has a building");
  assert.match(
    view.text(),
    new RegExp((venue.buildingName ?? building.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  );
  assert.match(view.text(), /\d+(\.\d)? km away|\d+ m away/);
  const html = view.html();
  assert.ok(html.indexOf("Directions") < html.indexOf("View stall details"), "Directions leads");

  await view.press(view.findByText("Directions"));
  assert.equal(opened.length, 1);
  assert.match(opened[0], /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/);
  assert.ok(opened[0].includes(encodeURIComponent(venue.name)));
  assert.equal(events("directions_opened")[0]?.properties?.source, "wheel");
});

test("MD-W7 a failed create or join is reported and says so", async () => {
  const reported = captureReports();
  const navigation = createFakeNavigation();
  const realStore = useWheelStore.getState();
  useWheelStore.setState({
    createParty: async () => {
      throw new Error("create failed");
    },
    joinParty: async () => {
      throw new Error("join failed");
    },
  });
  restores.push(() =>
    useWheelStore.setState({ createParty: realStore.createParty, joinParty: realStore.joinParty }),
  );
  const view = await renderScreen(WheelHomeScreen as never, {
    name: "WheelHome",
    params: undefined,
    navigation,
  });
  await view.press(view.findByLabel("Host a party"));
  assert.match(view.text(), /Couldn't start the party/);
  assert.ok(reported.some((report) => report.action === "create_party"));
  assert.equal(
    navigation.calls.filter((call) => call.method === "replace").length,
    0,
    "no lobby for a party that was not made",
  );

  const inputs = view.container.querySelectorAll("input");
  await view.type(inputs[0] as HTMLElement, "MAKAN7");
  await view.type(inputs[1] as HTMLElement, "Sam");
  await view.press(view.findByText("Join the room"));
  assert.match(view.text(), /Couldn't join the party/);
  assert.ok(reported.some((report) => report.action === "join_party"));
});

/** "7am" / "12am" for an hour 0-23, as the hours text writes it. */
function hourText(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
}

test("R5-3 late at night the wheel is filled with stalls that open soon, and still spins", async () => {
  const sgtHour = (new Date().getUTCHours() + 8) % 24;
  // v1 is open all day; the others open 3, 4 and 5 hours from now, so they are closed at any time.
  const opensLater = (offset: number) =>
    `Daily ${hourText(sgtHour + offset)}-${hourText(sgtHour + offset + 1)}`;
  const hours: Record<string, string> = {
    v1: "Daily 12am-11:59pm",
    v2: opensLater(3),
    v3: opensLater(4),
    v4: opensLater(5),
  };
  serve([
    dish("d1", "v1", 100),
    dish("d2", "v2", 200),
    dish("d3", "v3", 300),
    dish("d4", "v4", 400),
  ]);
  const base = discovery.getVenuesByIds;
  discovery.getVenuesByIds = (async (ids: string[]) =>
    (await base(ids)).map((venue) => ({
      ...venue,
      operatingHours: hours[venue.id],
    }))) as typeof discovery.getVenuesByIds;
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  assert.equal(useWheelStore.getState().entries.length, 4, "a wheel of four, not one");
  assert.match(view.text(), /We added 1 open stall and 3 that open soon near you/);
  assert.match(view.text(), /Closed now · Opens/);
  assert.ok(view.findByText("Spin"), "it can spin");
});

test("R5-3 one open stall reads '1 open stall', not '1 open stalls'", async () => {
  serve([dish("d1", "v1", 100)]);
  const party = await startWheel();
  const view = await renderLobby(party);
  await view.settle();
  assert.match(view.text(), /We added 1 open stall near you/);
  assert.doesNotMatch(view.text(), /1 open stalls/);
});

test("R5-4 the add sheet's search finds a stall by a dish it serves", async () => {
  await startWheel();
  discovery.searchVenuesByLocation = (async () => []) as typeof discovery.searchVenuesByLocation;
  discovery.searchDishes = (async () => [
    { dish: dish("Laksa", "v9", 100), score: 1 },
  ]) as typeof discovery.searchDishes;
  discovery.getVenuesByIds = (async (ids: string[]) =>
    ids.map((id) => ({
      id,
      buildingId: "b",
      name: "Sungei Road Stall",
      unitNumber: "01-01",
      floor: "L1",
      isOpen: true,
      topDishId: "",
      operatingHours: "",
      deliveryLinks: [],
    }))) as typeof discovery.getVenuesByIds;
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  await view.type(view.findByLabel("Search stalls or dishes"), "laksa");
  await new Promise((resolve) => setTimeout(resolve, 320));
  await view.settle();
  assert.ok(view.findByLabel("Add Sungei Road Stall to wheel"), "the laksa stall is listed");
  assert.doesNotMatch(view.text(), /No stalls found/);
});

test("R5-11 the Wheel uses sentence case", async () => {
  await startWheel();
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  assert.match(view.text(), /Add an option/);
  await view.press(view.findByText("Surprise"));
  assert.match(view.text(), /Surprise me/);
  assert.match(view.text(), /Pick for me/);
  assert.doesNotMatch(view.text(), /Add an Option|Surprise Me!|Pick for Me/);
});

test("R5-12 Surprise with nothing left says so in the sheet, not in an alert", async () => {
  await startWheel();
  const repository = getDataRepository();
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  // Put every stall on the wheel.
  const everyStall = repository
    .listBuildings()
    .flatMap((b) => repository.listVenuesByBuilding(b.id));
  useWheelStore.setState({
    entries: everyStall.map((stall, position) => ({
      id: `e-${stall.id}`,
      partyId: "p1",
      addedByMemberId: "m1",
      venueId: stall.id,
      buildingId: stall.buildingId,
      label: stall.name,
      imageUrl: "",
      isEliminated: false,
      position,
      addedAt: new Date().toISOString(),
    })),
  });
  await view.press(view.findByText("Surprise"));
  assert.match(view.text(), /Every stall is already on the wheel/);
  const button = view.findByLabel(/Pick a random stall/) as HTMLElement;
  assert.equal(button.getAttribute("aria-disabled"), "true");
});

test("a full wheel says so in the sheet's live header line, not in an alert", async () => {
  await startWheel();
  const repository = getDataRepository();
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  // Twelve options that are not demo stalls, so Surprise still has a stall to offer.
  const buildingId = repository.listBuildings()[0].id;
  useWheelStore.setState({
    entries: Array.from({ length: 12 }, (_, position) => ({
      id: `e-${position}`,
      partyId: "p1",
      addedByMemberId: "m1",
      venueId: `venue-not-in-demo-${position}`,
      buildingId,
      label: `Option ${position + 1}`,
      imageUrl: "",
      isEliminated: false,
      position,
      addedAt: new Date().toISOString(),
    })),
  });
  await view.press(view.findByText("Surprise"));
  await view.press(view.findByLabel(/Pick a random stall/));
  assert.equal(useWheelStore.getState().entries.length, 12);
  const header = view.findByTestId("wheel-add-sheet-count");
  assert.match(
    header?.textContent ?? "",
    /The wheel is full\. Remove an option first \(up to 12\)\./,
  );
});

async function renderWinnerPopup() {
  const repository = getDataRepository();
  const venue = repository.getVenueById(repository.listPopularNearby()[0].venueId)!;
  await startWheel();
  // The demo account has saved this stall already; start from nothing saved.
  useStallInteractionStore.setState({ interactions: {}, isLoaded: true });
  useWheelStore.setState({
    entries: [
      {
        id: "entry-1",
        partyId: "p1",
        addedByMemberId: "m1",
        venueId: venue.id,
        buildingId: venue.buildingId,
        label: venue.name,
        imageUrl: "",
        isEliminated: false,
        position: 0,
        addedAt: new Date().toISOString(),
      },
    ],
  });
  const navigation = createFakeNavigation();
  const view = await renderScreen(WheelResultModal as never, {
    name: "WheelResult",
    params: { winnerEntryId: "entry-1" },
    navigation,
  });
  await view.settle();
  return { view, navigation, venue };
}

test("the winner pop-up saves the stall for a signed-in diner and toggles it back", async () => {
  await enterScenario("user");
  const { view, venue } = await renderWinnerPopup();
  assert.ok(view.findByText("Save stall"), "the pop-up offers Save stall");
  await view.press(view.findByText("Save stall"));
  await view.settle();
  assert.equal(useStallInteractionStore.getState().interactions[venue.id]?.isSaved, true);
  assert.ok(view.findByText("Saved"), "the button now says Saved");
  await view.press(view.findByText("Saved"));
  await view.settle();
  assert.equal(useStallInteractionStore.getState().interactions[venue.id]?.isSaved, false);
});

test("a guest who taps Save stall is asked to sign in, and nothing is saved", async () => {
  const { view, venue } = await renderWinnerPopup();
  await view.press(view.findByText("Save stall"));
  await view.settle();
  assert.equal(useStallInteractionStore.getState().interactions[venue.id]?.isSaved ?? false, false);
  assert.equal(useUIStore.getState().toast?.message, "Sign in to save this stall.");
});

test("Spin again closes the winner pop-up instead of replacing it", async () => {
  const { view, navigation } = await renderWinnerPopup();
  await view.press(view.findByText("Spin again"));
  const methods = navigation.calls.map((call) => call.method);
  assert.ok(methods.includes("goBack"), "the pop-up is dismissed");
  assert.ok(!methods.includes("replace"), "no screen is swapped in behind it");
  assert.equal(useWheelStore.getState().party?.status, "spinning", "the next spin has started");
});

test("R5-5 the remove button and Done reach 44 pt", () => {
  const lobby = readFileSync("src/app/screens/wheel/WheelLobbyScreen.tsx", "utf8");
  const sheet = readFileSync("src/app/screens/wheel/WheelEntryAddSheet.tsx", "utf8");
  assert.match(lobby, /Remove \$\{item\.label\}[\s\S]*minHeight: 44,\s+minWidth: 44/);
  assert.match(lobby, /onPress=\{handleLeave\}\s+style=\{\{[^}]*minHeight: 44/);
  // Chip draws its own 44 pt touch area (Chip.render.test.tsx).
  assert.match(sheet, /<Chip\s+label="Done"\s+accessibilityLabel="Done adding options"/);
});

test("R5-6 the winner card has a Reduce Motion branch, starts at 95% and uses a symbol, not an emoji", async () => {
  const src = readFileSync("src/app/screens/wheel/WheelResultModal.tsx", "utf8");
  assert.match(src, /WINNER_CARD_START_SCALE = 0\.95/);
  assert.match(src, /useSharedValue\(reduceMotion \? 1 : WINNER_CARD_START_SCALE\)/);
  assert.match(src, /scale\.value = reduceMotion \? 1 : withTiming\(1, timing\)/);
  assert.doesNotMatch(src, /🎉/);
  useWheelStore.setState({
    entries: [
      {
        id: "entry-1",
        partyId: "p1",
        addedByMemberId: "m1",
        venueId: "no-such-venue",
        buildingId: "b",
        label: "Mystery Stall",
        imageUrl: "",
        isEliminated: false,
        position: 0,
        addedAt: new Date().toISOString(),
      },
    ],
  });
  const view = await renderScreen(WheelResultModal as never, {
    name: "WheelResult",
    params: { winnerEntryId: "entry-1" },
  });
  await view.settle();
  assert.doesNotMatch(view.text(), /🎉/);
  assert.equal(
    view.container.querySelectorAll('[data-stub="lucide-react-native.PartyPopper"]').length,
    1,
  );
});

test("R5-7 the spin ticks with selection haptics and ends with a success notification", () => {
  const src = readFileSync("src/app/screens/wheel/WheelSpinScreen.tsx", "utf8");
  assert.match(src, /Haptics\.selectionAsync\(\)/);
  assert.match(src, /Haptics\.notificationAsync\(Haptics\.NotificationFeedbackType\.Success\)/);
  assert.doesNotMatch(src, /ImpactFeedbackStyle/);
});

test("the add sheet names your dietary needs in words, not in codes", async () => {
  useWheelStore.getState().reset();
  await useWheelStore
    .getState()
    .createParty("classic", "manual", undefined, ["pork_free", "halal"]);
  const view = await render(
    createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }),
  );
  assert.match(view.text(), /needs: Pork-free, Halal/);
  assert.doesNotMatch(view.text(), /PORK_FREE/i);
});

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

test("host and guest who add at the same moment still draw one wheel and one winner", async () => {
  const host = createWheelStore();
  const guest = createWheelStore();
  const party = await host.getState().createParty("classic", "manual");
  await guest.getState().joinParty(party.code, "Sam");
  // Each phone lists its own stall first and the other's when it arrives.
  host.getState().addEntry("v-host", "b", "Host pick", "");
  guest.getState().addEntry("v-guest", "b", "Guest pick", "");
  await wait(80);
  const labels = (store: typeof host) => store.getState().entries.map((entry) => entry.label);
  assert.deepEqual(labels(host), ["Host pick", "Guest pick"]);
  assert.deepEqual(labels(guest), ["Guest pick", "Host pick"]);

  host.getState().triggerSpin();
  await wait(80);
  const slices = (store: typeof host) =>
    selectSpinEntries(store.getState().entries, store.getState().spinEntryIds).map((e) => e.label);
  assert.deepEqual(slices(guest), slices(host));
  assert.equal(guest.getState().party?.spinSeed, host.getState().party?.spinSeed);
  guest.getState().reset();
  host.getState().leaveParty();
});

/** Another phone hosts a wheel with two stalls; this phone's store joins it as Sam. */
async function joinHostedWheel() {
  useWheelStore.getState().reset();
  const host = createWheelStore();
  const party = await host.getState().createParty("classic", "manual");
  host.getState().addEntry("v1", "b", "One", "");
  host.getState().addEntry("v2", "b", "Two", "");
  restores.push(() => host.getState().leaveParty());
  const join = () => useWheelStore.getState().joinParty(party.code, "Sam");
  return { host, party, join };
}

/** A fake navigation whose focus the test moves, as opening and closing a screen would. */
function createFocusableNavigation() {
  const navigation = createFakeNavigation();
  const listeners = new Map<string, Set<() => void>>();
  let focused = true;
  navigation.isFocused = () => focused;
  navigation.addListener = ((name: string, listener: () => void) => {
    const set = listeners.get(name) ?? new Set();
    listeners.set(name, set.add(listener));
    return () => set.delete(listener);
  }) as never;
  const setFocused = (next: boolean) =>
    act(async () => {
      focused = next;
      listeners.get(next ? "focus" : "blur")?.forEach((listener) => listener());
    });
  return { navigation, setFocused };
}

test("a guest's own diet joins the party with them", async () => {
  const { party } = await joinHostedWheel();
  const { profile } = useProfileStore.getState();
  useProfileStore.setState({ profile: { ...profile, dietaryPreferences: ["halal"] } });
  restores.push(() => useProfileStore.setState({ profile }));
  const view = await renderScreen(WheelHomeScreen as never, {
    name: "WheelHome",
    params: undefined,
  });
  const inputs = view.container.querySelectorAll("input");
  await view.type(inputs[0] as HTMLElement, party.code);
  await view.type(inputs[1] as HTMLElement, "Sam");
  await view.press(view.findByText("Join the room"));
  const { members, myMemberId } = useWheelStore.getState();
  assert.deepEqual(members.find((member) => member.id === myMemberId)?.dietaryPreferences, [
    "halal",
  ]);
});

test("a guest in the lobby is taken to the wheel each time the host spins, once per spin", async () => {
  const { host, party, join } = await joinHostedWheel();
  await join();
  const { navigation, setFocused } = createFocusableNavigation();
  const view = await renderScreen(WheelLobbyScreen as never, {
    name: "WheelLobby",
    params: { partyId: party.id },
    navigation,
  });
  const opened = () =>
    navigation.calls.filter((call) => call.method === "navigate").map((call) => call.args[0]);
  assert.match(view.text(), /Waiting for the host to start the spin/);
  await act(async () => host.getState().triggerSpin());
  await wait(80);
  assert.deepEqual(opened(), ["WheelSpin"]);

  // Swiping back during the spin stays in the lobby; the winner then opens there.
  await setFocused(false);
  await setFocused(true);
  assert.deepEqual(opened(), ["WheelSpin"]);
  await act(async () => host.getState().completeSpin(host.getState().entries[0].id));
  await wait(80);
  assert.deepEqual(opened(), ["WheelSpin", "WheelResult"]);

  await act(async () => {
    host.getState().resetSpin();
    host.getState().triggerSpin();
  });
  await wait(80);
  assert.deepEqual(opened(), ["WheelSpin", "WheelResult", "WheelSpin"]);
});

test("a winner shown by the spin screen is not opened again when the guest returns to the lobby", async () => {
  const { host, party, join } = await joinHostedWheel();
  await join();
  const { navigation, setFocused } = createFocusableNavigation();
  await renderScreen(WheelLobbyScreen as never, {
    name: "WheelLobby",
    params: { partyId: party.id },
    navigation,
  });
  await act(async () => host.getState().triggerSpin());
  await wait(80);
  await setFocused(false);
  await act(async () => host.getState().completeSpin(host.getState().entries[0].id));
  await wait(80);
  await setFocused(true);
  assert.equal(useWheelStore.getState().party?.status, "resolved");
  assert.equal(navigation.calls.filter((call) => call.args[0] === "WheelResult").length, 0);
});

test("a guest who joins after the wheel landed sees the winner", async () => {
  const { host, party, join } = await joinHostedWheel();
  host.getState().triggerSpin();
  const winner = host.getState().entries[1].id;
  host.getState().completeSpin(winner);
  await join();
  const view = await renderLobby(party);
  await view.settle();
  assert.deepEqual(view.navigation.calls.find((call) => call.method === "navigate")?.args, [
    "WheelResult",
    { partyId: party.id, winnerEntryId: winner },
  ]);
});

test("a host's Spin opens the wheel once, and swiping back out of it unlocks the options", async () => {
  useLocationStore.setState({ permission: "denied", currentLocation: undefined });
  const party = await startWheel();
  useWheelStore.getState().addEntry("v1", "b", "One", "");
  useWheelStore.getState().addEntry("v2", "b", "Two", "");
  const { navigation, setFocused } = createFocusableNavigation();
  const view = await renderScreen(WheelLobbyScreen as never, {
    name: "WheelLobby",
    params: { partyId: party.id },
    navigation,
  });
  await view.press(view.findByText("Spin"));
  assert.equal(navigation.calls.filter((call) => call.method === "navigate").length, 1);
  assert.equal(useWheelStore.getState().party?.status, "spinning");
  await setFocused(false);
  assert.equal(useWheelStore.getState().party?.status, "spinning");
  await setFocused(true);
  assert.equal(useWheelStore.getState().party?.status, "lobby");
  await view.press(view.findByLabel("Remove One from the wheel"));
  assert.equal(useWheelStore.getState().entries.length, 1);
});

test("the wheel keeps drawing the options the spin started with when one arrives mid-spin", async () => {
  const party = await startWheel();
  const wheel = useWheelStore.getState();
  wheel.addEntry("v1", "b", "One", "");
  wheel.addEntry("v2", "b", "Two", "");
  wheel.triggerSpin();
  const view = await renderScreen(WheelSpinScreen as never, {
    name: "WheelSpin",
    params: { partyId: party.id },
  });
  assert.ok(view.findByLabel("Hungry wheel with 2 options: One, Two"));
  await act(async () =>
    wheel._onEvent({
      type: "entry_added",
      entry: { ...useWheelStore.getState().entries[0], id: "late", venueId: "v3", label: "Late" },
    }),
  );
  assert.equal(useWheelStore.getState().entries.length, 3);
  assert.ok(view.findByLabel("Hungry wheel with 2 options: One, Two"), "same slices, same winner");
  assert.match(view.text(), /2 options active/);
  await act(async () => useWheelStore.getState().resetSpin());
  assert.ok(view.findByLabel("Hungry wheel with 3 options: One, Two, Late"), "in for the next one");
});

test("the winner pop-up closes when someone else starts the next spin", async () => {
  const { navigation } = await renderWinnerPopup();
  assert.equal(navigation.calls.length, 0);
  await act(async () => useWheelStore.getState().triggerSpin());
  assert.deepEqual(
    navigation.calls.map((call) => call.method),
    ["goBack"],
  );
});

test("Save on the winner pop-up reads the saved stalls again after a failed read", async () => {
  captureReports();
  await enterScenario("user");
  const store = useStallInteractionStore.getState();
  let fails = true;
  let reads = 0;
  useStallInteractionStore.setState({
    loadInteractions: async () => {
      reads += 1;
      if (fails) throw new Error("offline");
      useStallInteractionStore.setState({ interactions: {}, isLoaded: true });
    },
  });
  restores.push(() =>
    useStallInteractionStore.setState({ loadInteractions: store.loadInteractions }),
  );
  const venueId = getDataRepository().listPopularNearby()[0].venueId;
  await startWheel();
  useWheelStore.getState().addEntry(venueId, "b", "Winner", "");
  useStallInteractionStore.setState({ interactions: {}, isLoaded: false });
  const view = await renderScreen(WheelResultModal as never, {
    name: "WheelResult",
    params: { winnerEntryId: useWheelStore.getState().entries[0].id },
  });
  await view.settle();
  await view.press(view.findByText("Save stall"));
  assert.equal(
    useUIStore.getState().toast?.message,
    "Couldn't load your saved stalls. Try again.",
    "not 'Still loading' for ever",
  );
  fails = false;
  await view.press(view.findByText("Save stall"));
  await view.settle();
  assert.equal(reads, 3);
  assert.equal(useStallInteractionStore.getState().interactions[venueId]?.isSaved, true);
});

test("'Closed now' goes when the stall opens while the lobby is on screen", async () => {
  const sgtHour = (new Date().getUTCHours() + 8) % 24;
  const opens = `Daily ${hourText(sgtHour + 2)}-${hourText(sgtHour + 4)}`;
  serve([dish("d1", "v1", 100), dish("d2", "v2", 200)]);
  const base = discovery.getVenuesByIds;
  discovery.getVenuesByIds = (async (ids: string[]) =>
    (await base(ids)).map((venue) =>
      venue.id === "v2" ? { ...venue, operatingHours: opens } : venue,
    )) as typeof discovery.getVenuesByIds;
  // The one long timer is the lobby's: keep it, and let the test say when it is time.
  const realSetTimeout = globalThis.setTimeout;
  const realNow = Date.now;
  let alarm: { run: () => void; delay: number } | undefined;
  globalThis.setTimeout = ((run: () => void, delay = 0, ...rest: unknown[]) => {
    if (delay < 30 * 60_000) return realSetTimeout(run, delay, ...(rest as []));
    alarm = { run, delay };
    return 0;
  }) as typeof setTimeout;
  restores.push(() => {
    globalThis.setTimeout = realSetTimeout;
    Date.now = realNow;
  });
  const view = await renderLobby(await startWheel());
  await view.settle();
  assert.match(view.text(), /Closed now · Opens/);
  assert.match(view.text(), /1 open stall and 1 that open soon/);
  assert.ok(alarm && alarm.delay <= 2 * 60 * 60_000, "set for the opening time");
  const { run, delay } = alarm;
  Date.now = () => realNow() + delay;
  await act(async () => run());
  assert.doesNotMatch(view.text(), /Closed now/);
  assert.match(view.text(), /We added 2 open stalls/);
});

const renderSheet = () =>
  render(createElement(WheelEntryAddSheet as never, { visible: true, onClose: () => undefined }));

test("a new search in the add sheet never shows the last search's stalls, and says it is searching", async () => {
  await startWheel();
  serve([]);
  const found = (query?: string) => [
    {
      id: `stall-${query}`,
      buildingId: "b",
      name: `Stall for ${query}`,
      unitNumber: "01-01",
      floor: "L1",
      isOpen: true,
      topDishId: "",
      operatingHours: "",
      deliveryLinks: [],
    },
  ];
  discovery.searchVenuesByLocation = (async ({ query }: { query?: string }) =>
    query === "nothing" ? [] : found(query)) as typeof discovery.searchVenuesByLocation;
  const view = await renderSheet();
  const input = view.findByLabel("Search stalls or dishes");
  await view.type(input, "zzlaksa");
  assert.match(view.text(), /Searching stalls…/);
  assert.doesNotMatch(view.text(), /No stalls found/);
  await wait(320);
  assert.ok(view.findByLabel("Add Stall for zzlaksa to wheel"));

  await view.type(input, "nothing");
  assert.equal(view.findByLabel("Add Stall for zzlaksa to wheel"), null);
  assert.match(view.text(), /Searching stalls…/);
  await wait(320);
  assert.match(view.text(), /No stalls found/);
  assert.doesNotMatch(view.text(), /Searching stalls…/);
});

test("'Add anyway' after someone else added the stall says so and adds no second slice", async () => {
  const repository = getDataRepository();
  const venue = repository.getVenueById(repository.listPopularNearby()[0].venueId)!;
  // A need no demo dish meets, so the diet alert comes up.
  await useWheelStore
    .getState()
    .createParty("classic", "manual", undefined, ["no-such-need" as never]);
  serve([]);
  discovery.searchVenuesByLocation = (async () => [
    venue,
  ]) as typeof discovery.searchVenuesByLocation;
  const originalAlert = Alert.alert;
  let addAnyway: (() => void) | undefined;
  Alert.alert = (_title, _message, buttons) => {
    addAnyway = buttons?.find((button) => button.text === "Add anyway")?.onPress as () => void;
  };
  restores.push(() => {
    Alert.alert = originalAlert;
  });
  const view = await renderSheet();
  await view.type(view.findByLabel("Search stalls or dishes"), "zz");
  await wait(320);
  await view.press(view.findByLabel(`Add ${venue.name} to wheel`));
  assert.ok(addAnyway, "the alert is up");
  await act(async () => {
    useWheelStore.getState().addEntry(venue.id, venue.buildingId, venue.name, "");
  });
  await act(async () => addAnyway?.());
  assert.equal(useWheelStore.getState().entries.length, 1);
  const header = view.findByTestId("wheel-add-sheet-count")?.textContent ?? "";
  assert.match(header, /is already on the wheel/);
});

test("Faves lists the stalls of saved dishes from the server, and a failed read can be tried again", async () => {
  captureReports();
  await startWheel();
  const { profile } = useProfileStore.getState();
  useProfileStore.setState({ profile: { ...profile, favouriteDishIds: ["not-on-this-phone"] } });
  restores.push(() => useProfileStore.setState({ profile }));
  serve([]);
  discovery.getSavedDishCards = async () => {
    throw new Error("offline");
  };
  const view = await renderSheet();
  await view.press(view.findByText("Faves"));
  await view.settle();
  assert.match(view.text(), /Couldn't load your favourites/);
  assert.doesNotMatch(view.text(), /No favourites yet/);

  discovery.getSavedDishCards = async (ids) => [{ id: ids[0], name: "Laksa", venueId: "v7" }];
  await view.press(view.findByText("Try again"));
  await view.settle();
  await view.press(view.findByLabel("Add Venue v7 to wheel"));
  assert.equal(useWheelStore.getState().entries[0]?.venueId, "v7");

  useProfileStore.setState({ profile: { ...profile, favouriteDishIds: [] } });
  await wait(20);
  assert.match(view.text(), /No favourites yet/);
});
