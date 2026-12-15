// Decide for Me quiz and result, clicked through with a controlled search pool.
// Run with `node scripts/test-render.mjs src/app/screens/discover/decide.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { act } from "react";
import { applyAffinityEvent } from "@/lib/ai/foodHistory";
import { AccessibilityInfo, Linking } from "react-native";

import { DecideForMeQuizScreen } from "@/app/screens/discover/DecideForMeQuizScreen";
import { DecideForMeResultScreen } from "@/app/screens/discover/DecideForMeResultScreen";
import { DAY_ORDER, getSingaporeDay } from "@/utils/operatingHours";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import {
  EXPERIMENTS,
  resetExperimentSession,
  setExperimentFlagSource,
  setExperimentOverride,
  type ExperimentFlagSource,
} from "@/lib/experiments/experiments";
import { WheelResultModal } from "@/app/screens/wheel/WheelResultModal";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { useDiscoveryStore } from "@/store/useDiscoveryStore";
import { useUIStore } from "@/store/useUIStore";
import { useWheelStore } from "@/store/useWheelStore";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { cleanup, createFakeNavigation, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DishDetail, SearchFilters, TasteVector } from "@/types/domain";

const NEUTRAL: TasteVector = { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
const HERE = { latitude: 1.3521, longitude: 103.8198 };

function dish(id: string, name: string, overrides: Partial<DishDetail> = {}): DishDetail {
  return {
    id,
    venueId: `venue-${id}`,
    buildingId: "b",
    venueName: `${name} Stall`,
    unitNumber: "01-01",
    floor: "L1",
    name,
    imageUrl: "",
    distanceMeters: 120,
    rating: 4.5,
    reviewCount: 10,
    price: 5,
    priceRange: "$",
    tasteTags: [],
    tasteVector: { sweet: 8, spicy: 2, sour: 3, salty: 6, rich: 7, aromatic: 4 },
    tasteConfidence: 1,
    dietaryFlags: [],
    gallery: [],
    mustOrder: false,
    availabilityFlags: [],
    reviews: [],
    ...overrides,
  };
}

const discovery = getHungryService().discovery;
const originals = {
  searchDishes: discovery.searchDishes,
  getVenuesByIds: discovery.getVenuesByIds,
  getVenue: discovery.getVenue,
};
let searchCalls: SearchFilters[] = [];

function serve(pool: DishDetail[] | (() => Promise<DishDetail[]>)) {
  searchCalls = [];
  discovery.searchDishes = (async (filters: SearchFilters) => {
    searchCalls.push(filters);
    const dishes = typeof pool === "function" ? await pool() : pool;
    return dishes.map((item) => ({ dish: item, score: 1 }));
  }) as typeof discovery.searchDishes;
  discovery.getVenuesByIds = (async () => []) as typeof discovery.getVenuesByIds;
  discovery.getVenue = (async () => {
    throw new Error("no venue");
  }) as typeof discovery.getVenue;
}

const events = (name: string) =>
  getTrackedAnalyticsEvents().filter((record) => record.event === name);

beforeEach(async () => {
  await enterScenario("guest");
  useLocationStore.setState({ permission: "granted", currentLocation: HERE });
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, tasteVector: NEUTRAL, favouriteDishIds: [] },
    tasteInteractionEvents: [],
  }));
  useSessionStore.setState({ hasSkippedTasteQuiz: true });
  useDiscoveryStore.getState().setDecideForMe(undefined);
  // Swipes commit at once under Reduce Motion; one test below covers the animated path.
  useUIStore.setState({ reducedMotionEnabled: true, toast: null });
  clearTrackedAnalyticsEvents();
});

afterEach(async () => {
  await cleanup();
  useUIStore.setState({ reducedMotionEnabled: false });
  Object.assign(discovery, originals);
  setExperimentFlagSource(undefined);
  resetExperimentSession();
});

const renderResult = (params?: object, navigation = createFakeNavigation()) =>
  renderScreen(DecideForMeResultScreen as never, { name: "DecideForMeResult", params, navigation });

test("a guest without a taste profile sees Popular near you, and the app's pick is not logged as a click", async () => {
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa")]);
  const view = await renderResult({ surface: "push" });
  assert.match(view.text(), /Chicken Rice/);
  assert.match(view.text(), /Popular near you/);
  assert.doesNotMatch(view.text(), /taste match|You like/);
  assert.equal(useProfileStore.getState().tasteInteractionEvents.length, 0);
  assert.deepEqual(useProfileStore.getState().profile.tasteVector, NEUTRAL);
  assert.deepEqual(
    events("decide_for_me_result_shown").map((record) => record.properties.dish_id),
    ["a"],
  );
});

test("the deck is titled by the Singapore meal time, with no quiz chips, radius chips or list", async () => {
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa")]);
  const view = await renderResult({ surface: "push" });
  assert.match(view.text(), /^(Breakfast|Lunch|Tea time|Dinner|Supper)Picked for you near/);
  assert.match(view.text(), /Swipe right on what you would eat/);
  assert.equal(view.container.querySelectorAll('[aria-label^="Search within"]').length, 0);
  assert.doesNotMatch(view.text(), /Other picks|Change answers|Palate match|Why this dish/);
  assert.ok(view.findByLabel("Go back"));
  // The top card says what, where and why, with exactly price, walk and open/halal tags.
  assert.ok(
    view.findByLabel(
      /^Chicken Rice at Chicken Rice Stall\. Popular near you\. S\$5\.00\. 2 min walk$/,
    ),
  );
  assert.ok(view.findByLabel("Not today"));
  assert.ok(view.findByLabel("I'd eat this"));
  assert.ok(view.findByLabel("Undo"));
});

test("a card with no photo is the orange plate, never a stock photo", async () => {
  serve([dish("a", "Chicken Rice")]);
  const view = await renderResult({ surface: "push" });
  assert.ok(view.findByTestId("decide-no-photo"));
  assert.ok(
    view.findByLabel("Chicken Rice Stall stall logo unavailable"),
    "initials without a logo",
  );
  assert.equal(view.container.querySelectorAll("img").length, 0);
});

test("Not today teaches dismissed once, does not refetch, and never offers a turned-down dish again", async () => {
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa")]);
  const view = await renderResult({ surface: "push" });
  assert.equal(searchCalls.length, 1);
  assert.equal(searchCalls[0].limit, 50, "Decide asks for the full pool");

  await view.press(view.findByLabel("Not today"));
  assert.match(view.text(), /Laksa/);
  assert.match(view.text(), /Every swipe tunes the next cards/);
  assert.equal(searchCalls.length, 1, "the taste signal does not reload the pool");
  const recorded = useProfileStore.getState().tasteInteractionEvents;
  assert.deepEqual(
    recorded.map((event) => [event.type, event.surface, event.dishId]),
    [["dismissed", "decide", "a"]],
  );
  assert.deepEqual(events("decide_swipe")[0].properties, {
    direction: "left",
    dish_id: "a",
    position: 0,
    surface: "push",
  });

  // The last card goes too: the deck looks one ring further out each time, the same two dishes
  // come back and stay hidden, and at the widest ring the screen says so instead of looping.
  await view.press(view.findByLabel("Not today"));
  await view.settle();
  assert.deepEqual(
    searchCalls.map((call) => call.radius),
    [1000, 2000, 4000],
  );
  assert.equal(events("decide_for_me_radius_expanded").length, 2);
  assert.match(view.text(), /You've seen every pick within 4\.0 km/);
  assert.equal(view.findByText("Chicken Rice"), null);
  assert.equal(events("decide_for_me_no_match").length, 0, "seen everything is not no-match");
});

test("Undo brings the card back and a re-swipe the same way sends no second signal", async () => {
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa"), dish("c", "Fish Soup")]);
  const view = await renderResult({ surface: "push" });
  assert.equal(view.findByLabel("Undo")?.getAttribute("aria-disabled"), "true");
  await view.press(view.findByLabel("Not today"));
  assert.match(view.text(), /Laksa/);
  await view.press(view.findByLabel("Undo"));
  assert.match(view.text(), /Chicken Rice/);
  assert.equal(events("decide_undo").length, 1);
  assert.equal(events("decide_undo")[0].properties.dish_id, "a");
  await view.press(view.findByLabel("Not today"));
  assert.equal(
    useProfileStore.getState().tasteInteractionEvents.filter((event) => event.dishId === "a")
      .length,
    1,
    "the dismissal is recorded once",
  );
  assert.deepEqual(
    events("decide_swipe").map((record) => record.properties.position),
    [0, 0],
  );
});

test("a swipe right teaches dish_like and opens the match with the stalls that sell it", async (t) => {
  const open = t.mock.method(Linking, "openURL", async () => true);
  serve([
    dish("a", "Chicken Rice", { venueName: "Tian Tian", distanceMeters: 160, price: 5 }),
    dish("b", "Chicken rice (large)", { venueName: "Ah Tai", distanceMeters: 240, price: 6 }),
    dish("c", "Laksa", { venueName: "Sungei Road", distanceMeters: 900 }),
    dish("d", "Chicken Rice", { venueName: "Far Stall", distanceMeters: 800, price: 4 }),
    dish("e", "Chicken Rice", { venueName: "Too Far", distanceMeters: 950, price: 4 }),
  ]);
  const navigation = createFakeNavigation();
  const view = await renderResult({ surface: "push" }, navigation);
  assert.match(view.text(), /Chicken Rice/);
  await view.press(view.findByLabel("I'd eat this"));

  assert.ok(view.findByTestId("decide-match"));
  assert.match(view.text(), /IT'S A MATCH/);
  assert.match(view.text(), /Eat it at3 nearby/);
  const rows = [...view.container.querySelectorAll('[role="radio"]')].map(
    (row) => row.getAttribute("aria-label") ?? "",
  );
  assert.equal(rows.length, 3);
  assert.match(rows[0], /^Tian Tian/, "the swiped stall comes first");
  assert.match(rows[1], /^Ah Tai/, "then the nearest others");
  assert.ok(view.findByText("Directions · 2 min walk"));
  assert.deepEqual(
    useProfileStore.getState().tasteInteractionEvents.map((event) => [event.type, event.dishId]),
    [["dish_like", "a"]],
  );
  assert.equal(events("decide_match_opened")[0].properties.dish_id, "a");

  // Picking another stall points Directions and the menu link at it.
  await view.press(view.findByLabel(/^Ah Tai/));
  assert.ok(view.findByText("Directions · 3 min walk"));
  await view.press(view.findByText("Directions · 3 min walk"));
  assert.equal(open.mock.callCount(), 1);
  assert.equal(events("directions_opened")[0].properties.stall_id, "venue-b");
  assert.equal(events("decide_directions_tapped")[0].properties.dish_id, "b");
  await view.press(view.findByText("See Ah Tai's menu"));
  assert.deepEqual(navigation.calls.at(-1), {
    method: "navigate",
    args: ["StallDetail", { venueId: "venue-b" }],
  });

  // Keep swiping goes back to the deck with the next card.
  await view.press(view.findByText("Keep swiping"));
  assert.equal(view.findByTestId("decide-match"), null);
  assert.ok(view.findByTestId("decide-top-card"));
});

test("a guest saving from the match view gets the sign-in sheet, not a silent save", async () => {
  serve([dish("a", "Chicken Rice")]);
  const view = await renderResult({ surface: "push" });
  await view.press(view.findByLabel("I'd eat this"));
  await view.press(view.findByLabel("Save Chicken Rice"));
  assert.deepEqual(useProfileStore.getState().profile.favouriteDishIds, []);
});

test("three left swipes on one food type push it back for the session, with a toast", async () => {
  serve([
    dish("l1", "Curry Laksa", { foodTypeTag: "Laksa" }),
    dish("l2", "Katong Laksa", { foodTypeTag: "Laksa" }),
    dish("l3", "Assam Laksa", { foodTypeTag: "Laksa" }),
    dish("l4", "Laksa Goreng", { foodTypeTag: "Laksa" }),
    dish("r1", "Chicken Rice", { foodTypeTag: "Rice" }),
  ]);
  const view = await renderResult({ surface: "push" });
  for (let index = 0; index < 3; index += 1) {
    if (index === 2)
      assert.ok(view.findByText("Chicken Rice"), "the demotion is already previewed");
    await view.press(view.findByLabel("Not today"));
  }
  assert.match(useUIStore.getState().toast?.message ?? "", /^Got it, fewer laksa (today|tonight)$/);
  assert.ok(view.findByLabel(/^Chicken Rice at/), "the other food type comes first now");
});

test("the card animates away before the next one when Reduce Motion is off", async (t) => {
  const animation = require("react-native-reanimated");
  const original = animation.withTiming;
  let finish: ((finished: boolean) => void) | undefined;
  animation.withTiming = (value: number, _options: unknown, done?: (finished: boolean) => void) => {
    if (done) finish = done;
    return value;
  };
  t.after(() => {
    animation.withTiming = original;
  });
  useUIStore.setState({ reducedMotionEnabled: false });
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa")]);
  const view = await renderResult({ surface: "push" });
  await view.press(view.findByLabel("Not today"));
  assert.ok(view.findByLabel(/^Chicken Rice at/), "still flying off");
  await view.press(view.findByLabel("Not today"));
  assert.ok(finish);
  await act(async () => finish?.(true));
  await view.settle();
  assert.ok(view.findByLabel(/^Laksa at/));
});

test("a failed load says so and retries, instead of claiming no match", async () => {
  let fail = true;
  serve(async () => {
    if (fail) throw new Error("offline");
    return [dish("a", "Chicken Rice")];
  });
  const view = await renderResult({ surface: "push" });
  assert.match(view.text(), /Couldn't load picks/);
  assert.doesNotMatch(view.text(), /No match found/);
  assert.equal(events("decide_for_me_no_match").length, 0);

  fail = false;
  let release: (dishes: DishDetail[]) => void = () => undefined;
  serve(() => new Promise<DishDetail[]>((resolve) => (release = resolve)));
  const panel = view.findByText("Couldn't load picks");
  await view.press(view.findByText("Try again"));
  assert.equal(view.findByText("Couldn't load picks"), panel);
  assert.equal(view.findByLabel("Finding a dish near you"), null);
  await act(async () => release([dish("a", "Chicken Rice")]));
  await view.settle();
  assert.match(view.text(), /Chicken Rice/);
});

test("a pick left from an earlier visit is not shown or logged while the pool loads", async () => {
  useDiscoveryStore.getState().setDecideForMe(dish("stale", "Old Lunch Pick"));
  let release: (dishes: DishDetail[]) => void = () => undefined;
  serve(() => new Promise<DishDetail[]>((resolve) => (release = resolve)));
  const view = await renderResult({ surface: "push" });
  assert.ok(view.findByLabel("Finding a dish near you"));
  assert.doesNotMatch(view.text(), /Old Lunch Pick/);
  assert.equal(events("decide_for_me_result_shown").length, 0);

  await act(async () => release([dish("a", "Chicken Rice")]));
  await view.settle();
  assert.match(view.text(), /Chicken Rice/);
  assert.deepEqual(
    events("decide_for_me_result_shown").map((record) => record.properties.dish_id),
    ["a"],
  );
});

test("a dish with no price says Price not listed, never S$0.00", async () => {
  serve([
    dish("a", "Mystery Noodles", { price: 0, priceRange: "" }),
    dish("b", "Laksa", { price: 0 }),
  ]);
  const view = await renderResult({ surface: "push" });
  assert.match(view.text(), /Price not listed/);
  assert.doesNotMatch(view.text(), /S\$0\.00/);
  assert.equal(view.findByLabel(/S\$0\.00/), null);
});

test("decide_initial_radius_v1: the control arm starts at 0.5 km, the shipped arm at 1 km", async () => {
  setExperimentOverride("decide_initial_radius_v1", "control");
  try {
    serve([dish("a", "Chicken Rice")]);
    const view = await renderResult({ surface: "push" });
    assert.equal(searchCalls[0].radius, 500);
    assert.match(view.text(), /Chicken Rice/);
  } finally {
    setExperimentOverride("decide_initial_radius_v1", null);
  }
});

test("MD-D3 with no location the result screen asks for it instead of the area picker", async () => {
  useLocationStore.setState({ permission: "unknown", manualCoordinate: undefined });
  serve([dish("a", "Chicken Rice")]);
  const view = await renderResult({ surface: "push" });
  assert.ok(view.findByTestId("location-gate"));
  assert.equal(view.findByText("Choose your area"), null);
  assert.equal(searchCalls.length, 0, "nothing is searched without a location");
});

test("MD-B10 opening hours are read once per stall for the visit, not again for every radius", async () => {
  serve([dish("a", "Chicken Rice"), dish("b", "Laksa")]);
  const asked: string[][] = [];
  discovery.getVenuesByIds = (async (ids: string[]) => {
    asked.push(ids);
    return ids.map((id) => ({
      id,
      name: id,
      operatingHours: "Daily 12am-11:59pm",
      isOpen: true,
    }));
  }) as unknown as typeof discovery.getVenuesByIds;
  const view = await renderResult({ surface: "push" });
  assert.equal(asked.length, 1);
  await view.press(view.findByLabel("Not today"));
  await view.press(view.findByLabel("Not today"));
  await view.settle();
  assert.ok(searchCalls.length > 1, "a wider ring was searched");
  assert.equal(asked.length, 1, "the same two stalls are not read again");
});

test("closed stalls come after the open ones, and say when they open", async () => {
  const today = getSingaporeDay();
  const otherDay = DAY_ORDER[(DAY_ORDER.indexOf(today) + 3) % 7];
  // The closed stall is nearest, but the open stall still leads.
  serve([dish("closed", "Closed Laksa", { distanceMeters: 50 }), dish("open", "Open Rice")]);
  discovery.getVenuesByIds = (async () => [
    {
      id: "venue-closed",
      name: "Closed Laksa Stall",
      operatingHours: `${otherDay} 10am-11am`,
      isOpen: false,
    },
    { id: "venue-open", name: "Open Rice Stall", operatingHours: "", isOpen: true },
  ]) as unknown as typeof discovery.getVenuesByIds;
  const view = await renderResult({ surface: "push" });
  await view.settle();
  assert.ok(view.findByLabel(/^Open Rice at/), "the open stall leads");
  await view.press(view.findByLabel("Not today"));
  assert.ok(view.findByLabel(/^Closed Laksa at Closed Laksa Stall\..*(Opens|Closed)/));
});

test("the no-match screen is a title and a way to look further", async () => {
  serve([]);
  const view = await renderResult({ surface: "push" });
  await view.settle();
  assert.match(view.text(), /No match found/);
  assert.equal(events("decide_for_me_no_match").length, 1);
  await view.press(view.findByText("Look within 2.0 km"));
  assert.equal(searchCalls.at(-1)?.radius, 2000);
});

test("a full page of picks asks for the next page, so one mall cannot fill the pool", async () => {
  const mall = Array.from({ length: 50 }, (_, index) =>
    dish(`mall-${index}`, `Mall Dish ${index}`, { buildingId: "mall", distanceMeters: 10 }),
  );
  const around = dish("around", "Hawker Prawn Mee", { buildingId: "hawker", distanceMeters: 700 });
  searchCalls = [];
  discovery.searchDishes = (async (filters: SearchFilters) => {
    searchCalls.push(filters);
    return filters.cursor
      ? [{ dish: around, score: 0.5 }]
      : mall.map((item, index) => ({ dish: item, score: 1 - index / 100 }));
  }) as typeof discovery.searchDishes;
  discovery.getVenuesByIds = (async () => []) as typeof discovery.getVenuesByIds;
  discovery.getVenue = (async () => {
    throw new Error("no venue");
  }) as typeof discovery.getVenue;
  await renderResult({ surface: "push" });
  assert.equal(searchCalls.length, 2);
  assert.equal(searchCalls[0].cursor, undefined);
  assert.deepEqual(searchCalls[1].cursor, { score: 1 - 49 / 100, dishId: "mall-49" });
});

// ---- Quiz ----

function navigationWithListeners() {
  const navigation = createFakeNavigation();
  const listeners: Record<string, ((event: { preventDefault(): void }) => void)[]> = {};
  Object.assign(navigation, {
    addListener: (name: string, callback: (event: { preventDefault(): void }) => void) => {
      (listeners[name] ??= []).push(callback);
      return () => {
        listeners[name] = listeners[name].filter((item) => item !== callback);
      };
    },
  });
  /** Fires beforeRemove as a hardware back would; true when the screen stopped it. */
  const systemBack = async () => {
    let prevented = false;
    await act(async () => {
      for (const listener of listeners.beforeRemove ?? []) {
        listener({ preventDefault: () => (prevented = true) });
      }
    });
    return prevented;
  };
  return { navigation, systemBack };
}

/** Lets taps through the double-tap guard by moving the clock on. */
function advanceClock() {
  const realNow = Date.now;
  let offset = 0;
  Date.now = () => realNow() + offset;
  return {
    step: () => (offset += 1000),
    restore: () => (Date.now = realNow),
  };
}

const renderQuiz = (navigation = createFakeNavigation(), params?: object) =>
  renderScreen(DecideForMeQuizScreen as never, { name: "DecideForMeQuiz", navigation, params });

test("system back steps back through the quiz, and leaves only from the first question", async () => {
  const clock = advanceClock();
  try {
    const { navigation, systemBack } = navigationWithListeners();
    const view = await renderQuiz(navigation as never);
    await view.press(view.findByLabel("Malay"));
    assert.match(view.text(), /QUESTION 2 OF 4/);
    assert.equal(await systemBack(), true);
    assert.match(view.text(), /QUESTION 1 OF 4/);
    assert.equal(await systemBack(), false, "at question 1 back leaves the quiz");
  } finally {
    clock.restore();
  }
});

test("MAP-V1: the iOS swipe is blocked natively (usePreventRemove) only after question 1", async () => {
  const clock = advanceClock();
  try {
    const navigation = createFakeNavigation();
    const view = await renderQuiz(navigation);
    assert.equal(navigation.isRemovePrevented(), false, "question 1: the swipe leaves the quiz");
    await view.press(view.findByLabel("Malay"));
    assert.match(view.text(), /QUESTION 2 OF 4/);
    assert.equal(navigation.isRemovePrevented(), true, "question 2: native dismiss is prevented");
  } finally {
    clock.restore();
  }
});

test("MAP-V1: the last answer still reaches the result, with removal no longer prevented", async () => {
  const clock = advanceClock();
  try {
    const navigation = createFakeNavigation();
    const preventedAtReplace: boolean[] = [];
    const record = navigation.replace;
    navigation.replace = (...args: unknown[]) => {
      preventedAtReplace.push(navigation.isRemovePrevented());
      record(...args);
    };
    const view = await renderQuiz(navigation);
    for (const label of ["Malay", "Rice", "Under S$8", "Spicy"]) {
      clock.step();
      await view.press(view.findByLabel(label));
    }
    assert.equal(navigation.calls.filter((call) => call.method === "replace").length, 1);
    assert.deepEqual(preventedAtReplace, [false]);
  } finally {
    clock.restore();
  }
});

test("a double tap answers one question, not the next one too", async () => {
  const view = await renderQuiz();
  await view.press(view.findByLabel("Malay"));
  // The next question's tile in the same slot, tapped straight after.
  await view.press(view.findByLabel("Rice"));
  assert.match(view.text(), /QUESTION 2 OF 4/);
});

test("MD-D3 with no location fix the quiz asks for location before question 1", async () => {
  useLocationStore.setState({ permission: "unknown", manualCoordinate: undefined });
  const view = await renderQuiz();
  assert.ok(view.findByTestId("location-gate"));
  assert.doesNotMatch(view.text(), /QUESTION 1 OF/);
  assert.match(view.text(), /Where are you eating\?/);
});

test("MD-D3 once a location is known the quiz starts at question 1", async () => {
  const view = await renderQuiz();
  assert.equal(view.findByTestId("location-gate"), null);
  assert.match(view.text(), /QUESTION 1 OF/);
});

test("finishing the quiz sends decide_quiz_completed once, announces each question, and passes the answers on", async () => {
  const clock = advanceClock();
  const announced: string[] = [];
  const originalAnnounce = AccessibilityInfo.announceForAccessibility;
  AccessibilityInfo.announceForAccessibility = (message: string) => announced.push(message);
  try {
    const navigation = createFakeNavigation();
    const view = await renderQuiz(navigation);
    for (const label of ["Malay", "Rice", "Under S$8", "Spicy"]) {
      clock.step();
      await view.press(view.findByLabel(label));
    }
    assert.ok(announced.includes("Question 2 of 4. Rice, noodles or something else?"));
    assert.deepEqual(
      navigation.calls.filter((call) => call.method === "replace"),
      [
        {
          method: "replace",
          args: [
            "DecideForMeResult",
            {
              surface: "discover",
              answers: { cuisine: "malay", staple: "rice", price: "under8", flavour: "spicy" },
            },
          ],
        },
      ],
    );
    assert.equal(events("decide_quiz_completed").length, 1);
    assert.equal(events("decide_quiz_completed")[0].properties.answered, 4);
    assert.equal(events("decide_for_me_triggered").length, 0, "Discover already counted the tap");
  } finally {
    AccessibilityInfo.announceForAccessibility = originalAnnounce;
    clock.restore();
  }
});

test("MD-A1 each question reached is counted once, so the drop-off step can be read", async () => {
  const clock = advanceClock();
  try {
    const view = await renderQuiz();
    await view.press(view.findByLabel("Malay"));
    clock.step();
    await view.press(view.findByLabel("Rice"));
    assert.deepEqual(
      events("decide_quiz_step_viewed").map((record) => record.properties),
      [
        { step: 1, questions: 4 },
        { step: 2, questions: 4 },
        { step: 3, questions: 4 },
      ],
    );
  } finally {
    clock.restore();
  }
});

test("Change answers reopens the quiz with the earlier answers selected", async () => {
  const view = await renderQuiz(createFakeNavigation(), { answers: { cuisine: "malay" } });
  // react-native-web drops aria-selected on buttons; the selected tile has the 2 px border.
  assert.match(view.findByLabel("Malay")?.getAttribute("style") ?? "", /border-top-width: 2px/);
  assert.match(view.findByLabel("Chinese")?.getAttribute("style") ?? "", /border-top-width: 1px/);
});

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

test("decide_quiz_v1: two_questions asks cuisine and price only; control asks all four", async () => {
  // A draft never reads PostHog, so preview the arms with QA overrides.
  setExperimentOverride("decide_quiz_v1", "two_questions");
  const view = await renderQuiz();
  assert.match(view.text(), /QUESTION 1 OF 2/);
  await view.press(view.findByLabel("Malay"));
  assert.match(view.text(), /How much do you want to spend\?/);
  await view.unmount();

  setExperimentOverride("decide_quiz_v1", "control");
  const controlView = await renderQuiz();
  assert.match(controlView.text(), /QUESTION 1 OF 4/);
  setExperimentOverride("decide_quiz_v1", null);
});

test("WheelResultModal shows the winner with the dark-on-amber Winner badge", async () => {
  const repository = getDataRepository();
  const venue = repository.getVenueById(repository.listPopularNearby()[0].venueId)!;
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
  const view = await renderScreen(WheelResultModal as never, {
    name: "WheelResult",
    params: { winnerEntryId: "entry-1" },
  });
  assert.match(view.text(), /Winner/);
  assert.match(view.text(), new RegExp(venue.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

/** Runs `body` as if decide_quiz_v1 were live, so the flag source is really consulted. */
async function whileRunning(body: () => Promise<void>) {
  const definition = EXPERIMENTS.decide_quiz_v1 as { status: string };
  const status = definition.status;
  definition.status = "running";
  try {
    await body();
  } finally {
    definition.status = status;
  }
}

test("decide_quiz_v1: the quiz exposes once, people who only see the result screen are not exposed", async () => {
  await whileRunning(async () => {
    const flags = fakeFlags({ decide_quiz_v1: "two_questions" });
    setExperimentFlagSource(flags.source);
    const quiz = await renderQuiz();
    assert.match(quiz.text(), /QUESTION 1 OF 2/);
    assert.equal(flags.state.exposures, 1, "the quiz exposes the arm it shows");
    await quiz.unmount();
    resetExperimentSession();

    const resultFlags = fakeFlags({ decide_quiz_v1: "two_questions" });
    setExperimentFlagSource(resultFlags.source);
    serve([dish("a", "Chicken Rice")]);
    await renderResult({ surface: "push" });
    assert.equal(resultFlags.state.exposures, 0);
  });
});

test("MAP-V5: flags that load after the quiz opens keep the four questions and expose no one", async () => {
  await whileRunning(async () => {
    let loaded = false;
    const changeListeners: (() => void)[] = [];
    let exposures = 0;
    setExperimentFlagSource({
      peek: () => (loaded ? "two_questions" : undefined),
      expose: () => {
        exposures += 1;
        return loaded ? "two_questions" : undefined;
      },
      hasLoaded: () => loaded,
      onChange: (listener) => {
        changeListeners.push(listener);
        return () => undefined;
      },
    });
    const view = await renderQuiz();
    assert.match(view.text(), /QUESTION 1 OF 4/);
    await act(async () => {
      loaded = true;
      for (const listener of changeListeners) listener();
    });
    assert.match(view.text(), /QUESTION 1 OF 4/);
    assert.equal(exposures, 0, "nobody is counted in two_questions after seeing four questions");
  });
});

test("R5-10 the open answer is a row under the grid labelled Any is fine, not a tile", async () => {
  const navigation = createFakeNavigation();
  const view = await renderQuiz(navigation);
  assert.ok(view.findByLabel("Any is fine"));
  assert.equal(view.findByLabel("Decide for me"), null, "no Decide for me tile in the grid");
  await view.press(view.findByLabel("Any is fine"));
  assert.match(view.text(), /QUESTION 2 OF 4/);
});

test("paired deck reuses granted location and bundled hours, widening for an eligible meal", async (t) => {
  const previous = process.env.EXPO_PUBLIC_ORACLE_PHONE;
  process.env.EXPO_PUBLIC_ORACLE_PHONE = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_ORACLE_PHONE;
    else process.env.EXPO_PUBLIC_ORACLE_PHONE = previous;
  });
  const location = { latitude: 1.338, longitude: 103.698 };
  useLocationStore.setState({ currentLocation: location });
  useProfileStore.setState(({ profile }) => ({
    profile: { ...profile, dietaryPreferences: ["vegetarian"] },
  }));
  serve([
    dish("side", "French Fries", { dietaryFlags: ["vegetarian"] }),
    dish("stale", "Tofu Rice", { dietaryFlags: ["vegetarian"] }),
    dish("unsafe", "Chicken Rice"),
    dish("closed", "Vegetable Rice", { dietaryFlags: ["vegetarian"] }),
    dish("near", "Mushroom Laksa", { dietaryFlags: ["vegetarian"], distanceMeters: 400 }),
    dish("meal", "Tofu Bento", { dietaryFlags: ["vegetarian"], distanceMeters: 1600 }),
  ]);
  const search = discovery.searchDishes;
  const otherDay = DAY_ORDER.find((day) => day !== getSingaporeDay(new Date()));
  discovery.searchDishes = (async (...args: Parameters<typeof search>) =>
    (await search(...args)).map((result) => ({
      ...result,
      decideEvidence: {
        checkedAtMs: result.dish.id === "stale" ? 0 : Date.now(),
        venue: {
          id: result.dish.venueId,
          name: result.dish.venueName,
          operatingHours: result.dish.id === "closed" ? `${otherDay} 10am-11am` : "Daily 24 hours",
          isOpen: result.dish.id !== "closed",
        },
      },
    }))) as unknown as typeof search;
  let reads = 0;
  discovery.getVenuesByIds = async () => {
    reads += 1;
    return [];
  };
  const view = await renderResult({ surface: "discover" });
  await view.settle();
  assert.match(view.text(), /Mushroom Laksa/);
  assert.match(view.text(), /Tofu Bento/);
  assert.doesNotMatch(view.text(), /French Fries|Chicken Rice|Vegetable Rice|Tofu Rice/);
  assert.equal(searchCalls.at(-1)?.radius, 2000);
  assert.equal(searchCalls[0]?.latitude, location.latitude);
  assert.equal(reads, 0);
});

test("paired replay rechecks eligibility without deleting the skipped history", async (t) => {
  const previous = process.env.EXPO_PUBLIC_ORACLE_PHONE;
  const saved = useProfileStore.getState();
  process.env.EXPO_PUBLIC_ORACLE_PHONE = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.EXPO_PUBLIC_ORACLE_PHONE;
    else process.env.EXPO_PUBLIC_ORACLE_PHONE = previous;
    useProfileStore.setState({ foodHistory: saved.foodHistory, profile: saved.profile });
  });
  useLocationStore.setState({ currentLocation: { latitude: 1.338, longitude: 103.698 } });
  const foodHistory = ["skip", "unsafe", "hidden"].map((dishId) =>
    applyAffinityEvent(undefined, { dishId, signal: "dismissed", decideSkip: dishId !== "hidden" }),
  );
  useProfileStore.setState({
    foodHistory,
    profile: { ...saved.profile, maxDishBudget: 8, dietaryPreferences: ["vegetarian"] },
  });
  serve([
    dish("hidden", "Hidden Bento", { dietaryFlags: ["vegetarian"], price: 6, priceBasis: "menu" }),
    dish("skip", "Mushroom Bento", { dietaryFlags: ["vegetarian"], price: 8, priceBasis: "menu" }),
    dish("over", "Expensive Rice", { dietaryFlags: ["vegetarian"], price: 9, priceBasis: "menu" }),
    dish("stale", "Old Rice", { dietaryFlags: ["vegetarian"], price: 6, priceBasis: "menu" }),
    dish("delivery", "Delivery Rice", {
      dietaryFlags: ["vegetarian"],
      price: 6,
      priceBasis: "delivery",
    }),
    dish("missing", "Undated Rice", {
      dietaryFlags: ["vegetarian"],
      price: 7,
      priceBasis: "counter",
    }),
    dish("unsafe", "Chicken Rice", { price: 6, priceBasis: "menu" }),
  ]);
  const search = discovery.searchDishes;
  discovery.searchDishes = (async (...args: Parameters<typeof search>) =>
    (await search(...args)).map((result) => ({
      ...result,
      decideEvidence: {
        checkedAtMs: Date.now(),
        catalogPriceCheckedAt:
          result.dish.id === "missing"
            ? undefined
            : result.dish.id === "stale"
              ? "2020-01-01"
              : new Date().toISOString(),
        venue: {
          id: result.dish.venueId,
          name: result.dish.venueName,
          operatingHours: "Daily 24 hours",
          isOpen: true,
        },
      },
    }))) as unknown as typeof search;
  const view = await renderResult();
  await view.settle();
  assert.match(view.text(), /Showing earlier picks that still match/);
  assert.match(view.text(), /Mushroom Bento/);
  assert.doesNotMatch(
    view.text(),
    /Chicken Rice|Expensive Rice|Old Rice|Delivery Rice|Undated Rice|Hidden Bento/,
  );
  assert.deepEqual(useProfileStore.getState().foodHistory, foodHistory);
  const before = searchCalls.length;
  await view.press(view.findByLabel("Not today"));
  await view.settle();
  assert.equal(searchCalls.length, before + 1);
  assert.match(view.text(), /Mushroom Bento/);
  assert.doesNotMatch(
    view.text(),
    /Chicken Rice|Expensive Rice|Old Rice|Delivery Rice|Undated Rice|Hidden Bento/,
  );

  await act(async () => {
    useProfileStore.setState(({ profile }) => ({ profile: { ...profile, maxDishBudget: 7 } }));
  });
  await view.settle();
  assert.doesNotMatch(view.text(), /Mushroom Bento|Undo last swipe/);
  assert.equal(view.findByLabel("Undo"), null);
  await act(async () => {
    useProfileStore.setState(({ profile }) => ({ profile: { ...profile, maxDishBudget: 8 } }));
  });
  await view.settle();
  await view.press(view.findByLabel("I'd eat this"));
  assert.ok(view.findByTestId("decide-match"));
  await act(async () => {
    useProfileStore.setState(({ profile }) => ({
      profile: { ...profile, dietaryPreferences: ["halal"] },
    }));
  });
  await view.settle();
  assert.equal(view.findByTestId("decide-match"), null);
  assert.doesNotMatch(view.text(), /Mushroom Bento/);
});

test("location and account changes discard the old visit and undo history", async (t) => {
  const previous = useSessionStore.getState().authenticatedUserId;
  t.after(() => {
    useSessionStore.setState({ authenticatedUserId: previous });
  });
  serve([dish("old1", "Chicken Rice"), dish("old2", "Laksa")]);
  const view = await renderResult();
  await view.press(view.findByLabel("Not today"));
  serve([dish("new1", "Fish Soup"), dish("new2", "Mee Pok")]);
  await act(async () => {
    useLocationStore.setState({ currentLocation: { ...HERE, latitude: HERE.latitude + 0.01 } });
  });
  await view.settle();
  assert.doesNotMatch(view.text(), /Chicken Rice|Laksa/);
  assert.match(view.text(), /Fish Soup/);
  await view.press(view.findByLabel("Undo"));
  assert.doesNotMatch(view.text(), /Chicken Rice/);
  await view.press(view.findByLabel("I'd eat this"));
  assert.ok(view.findByTestId("decide-match"));
  serve([dish("other", "Mushroom Bento")]);
  await act(async () => {
    useSessionStore.setState({ authenticatedUserId: "another-test-account" });
  });
  await view.settle();
  assert.equal(view.findByTestId("decide-match"), null);
  assert.match(view.text(), /Mushroom Bento/);
  assert.doesNotMatch(view.text(), /Fish Soup|Mee Pok/);
});
