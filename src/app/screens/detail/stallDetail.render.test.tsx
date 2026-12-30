// Stall page fixes from the round-three audit (STALL-*). Run with `npm run test:render`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import { Linking } from "react-native";
import test, { afterEach, beforeEach } from "node:test";
import type * as ClipboardModule from "expo-clipboard";

import { StallDetailScreen } from "@/app/screens/detail/StallDetailScreen";
import { ReportProblemScreen } from "@/app/screens/detail/ReportProblemScreen";
import { FavouritesScreen } from "@/app/screens/profile/FavouritesScreen";
import { StallInteractionBar } from "@/components/stall/StallInteractionBar";
import { PhotoPager } from "@/components/dish/PhotoPager";
import {
  resetExperimentSession,
  setExperimentFlagSource,
  type ExperimentFlagSource,
} from "@/lib/experiments/experiments";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, createFakeNavigation, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const Clipboard = require("expo-clipboard") as typeof ClipboardModule;

const STALL = "venue-tian-tian";
const restores: (() => void)[] = [];

function override<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(async () => {
  await enterScenario("user");
  useStallInteractionStore.getState()._reset();
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
  setExperimentFlagSource(undefined);
  resetExperimentSession();
});

const openStall = (venueId = STALL) =>
  renderScreen(StallDetailScreen as never, { name: "StallDetail", params: { venueId } });

function accessibleNodes(root: ParentNode) {
  return Array.from(root.querySelectorAll("[aria-label]")) as HTMLElement[];
}

test("STALL-X3: Back is the first thing a screen reader reaches on the stall page", async () => {
  const view = await openStall();
  assert.match(view.text(), /Tian Tian Chicken Rice/);
  assert.equal(accessibleNodes(view.container)[0]?.getAttribute("aria-label"), "Go back");
  assert.ok(view.findByLabel("Share stall"));
});

test("STALL-V1: Back and Share sit in a raised wrapper so the hero photo cannot cover them", async () => {
  const view = await openStall();
  const chrome = view.container.querySelector(
    '[data-testid="stall-detail-top-chrome"]',
  ) as HTMLElement | null;
  assert.ok(chrome, "the top chrome wrapper is rendered");
  assert.ok(Number(chrome.style.zIndex) >= 10, `zIndex is ${chrome.style.zIndex}`);
  const labels = accessibleNodes(chrome).map((node) => node.getAttribute("aria-label"));
  assert.deepEqual(labels, ["Go back", "Share stall"]);
  // The wrapper comes before the scroll view (and so before the hero photo).
  const firstPhoto = view.container.querySelector('[aria-label^="Photo "]');
  if (firstPhoto) {
    assert.ok(chrome.compareDocumentPosition(firstPhoto) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
});

test("STALL-2: the hours toggle holds only the status; today and each day are their own text", async () => {
  const view = await openStall();
  const toggle = view.findByLabel(/^Opening hours, /) ?? (null as unknown as HTMLElement);
  assert.ok(toggle, "the hours header is on the page");
  // Today's line is outside the toggle, so its label does not swallow it.
  assert.doesNotMatch(toggle.textContent ?? "", /Today|Hours:/);
  // Tian Tian has weekly hours in the mock data, so the header must be a working toggle.
  assert.equal(toggle.getAttribute("role"), "button", "the hours header expands");
  {
    await view.press(toggle);
    const rows = accessibleNodes(view.container).filter(
      (node) =>
        node !== toggle &&
        !toggle.contains(node) &&
        /, /.test(node.getAttribute("aria-label") ?? "") &&
        !/^Opening hours/.test(node.getAttribute("aria-label") ?? ""),
    );
    assert.ok(
      rows.some((node) => /AM|PM|am|pm|Closed/.test(node.getAttribute("aria-label") ?? "")),
      "each expanded day is announced as its own text",
    );
  }
});

test("STALL-10: the menu grid is titled Menu", async () => {
  const view = await openStall();
  assert.ok(view.findByText("Menu"));
  assert.equal(view.findByText("Signature dishes"), null);
});

test("STALL-X2: the couldn't-load state has a way back", async () => {
  override(getHungryService().discovery, "getVenue", async () => {
    throw new Error("offline");
  });
  const view = await openStall("venue-not-cached");
  assert.match(view.text(), /Couldn't load this stall/);
  const back = view.findByLabel("Go back");
  assert.ok(back);
  await view.press(back);
  assert.ok(view.navigation.calls.some((call) => call.method === "goBack"));
});

/** Collects reportError calls (it logs them under __DEV__). */
async function collectReports(body: () => Promise<void>) {
  const reports: unknown[][] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") reports.push(args.slice(1));
  };
  try {
    await body();
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
  return reports;
}

test("STALL-V3: a stall opened offline sends no error reports; a real failure still does", async () => {
  const offline = await collectReports(async () => {
    override(getHungryService().discovery, "getVenue", async () => {
      throw new TypeError("Network request failed");
    });
    const view = await openStall("venue-not-cached");
    assert.match(view.text(), /Couldn't load this stall/);
  });
  assert.equal(offline.length, 0, `reports: ${JSON.stringify(offline)}`);
  await cleanup();

  const broken = await collectReports(async () => {
    getHungryService().discovery.getVenue = async () => {
      throw new Error("column venues.foo does not exist");
    };
    await openStall("venue-not-cached");
  });
  assert.ok(
    broken.some((args) => (args[1] as { action?: string })?.action === "load_venue"),
    "an unexpected failure is reported",
  );
});

test("STALL-7: a failed later menu page says so, with Retry, and the count shows more exist", async () => {
  const discovery = getHungryService().discovery;
  const real = await discovery.getVenue(STALL);
  assert.ok(real, "mock stall exists");
  const dishes = getDataRepository().listDishesByVenue(STALL);
  assert.ok(dishes.length >= 2, "mock stall has dishes");
  const id = "venue-paged";
  override(discovery, "getVenue", async () => ({ ...real, id }));
  const pageCalls: unknown[] = [];
  override(discovery, "listDishesByVenuePage", async (_venueId: string, cursor?: unknown) => {
    pageCalls.push(cursor);
    if (!cursor) {
      return {
        dishes: dishes.slice(0, 2).map((dish) => ({ ...dish, venueId: id })),
        nextCursor: { score: 1, id: "cursor-1" },
      };
    }
    throw new Error("search_dishes timed out");
  });
  const view = await openStall(id);
  assert.ok(pageCalls.length >= 2, "the next page was read");
  assert.match(view.text(), /Couldn't load the rest of the menu/);
  assert.match(view.text(), /2\+ items/);
  const before = pageCalls.length;
  await view.press(view.findByText("Retry"));
  assert.ok(pageCalls.length > before, "Retry reads the page again");
});

test("a search query stays editable after the last short page arrives", async () => {
  const base = getServiceProvider();
  const venue = getDataRepository().getVenueById(STALL);
  const [first, second] = getDataRepository().listDishesByVenue(STALL);
  assert.ok(venue && first && second);
  const calls: (string | undefined)[] = [];
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: async () => venue,
        listStallMenuPage: async (_venueId, cursor) => {
          calls.push(cursor);
          return cursor ? { dishes: [second] } : { dishes: [first], nextCursor: "last-page" };
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  const search = view.findByLabel("Search this menu");
  assert.ok(search);
  await view.type(search, first.name);
  assert.deepEqual(calls, [undefined, "last-page"]);
  assert.ok(view.findByLabel("Search this menu"));
  await view.type(view.findByLabel("Search this menu"), "");
  assert.equal(view.findByLabel("Search this menu"), null);
});

test("halal is the stall's own tag, and price range and rating wait for the whole menu", async () => {
  const base = getServiceProvider();
  const venue = getDataRepository().getVenueById(STALL);
  const fixture = getDataRepository().listDishesByVenue(STALL)[0];
  assert.ok(venue && fixture);
  const dish = (id: string, price: number, flags: string[]) => ({
    ...fixture,
    id,
    name: `Dish ${id}`,
    price,
    rating: 4,
    reviewCount: 10,
    dietaryFlags: flags as typeof fixture.dietaryFlags,
  });
  let dietaryTags: string[] | undefined;
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: async () => ({ ...venue, dietaryTags }),
        listStallMenuPage: async (_venueId, cursor) =>
          cursor
            ? { dishes: [dish("c", 12, ["halal"])] }
            : {
                dishes: [dish("a", 5, ["halal"]), dish("b", 8, ["halal"])],
                nextCursor: "last-page",
              },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const partial = await openStall();
  assert.ok(partial.findByText("Dish a"), "the first page shows");
  assert.ok(!partial.findByTestId("stall-halal-tag"), "no halal claim from some dishes");
  assert.doesNotMatch(partial.text(), /S\$5\.00–S\$8\.00/);
  assert.ok(!partial.findByLabel(/dish ratings$/), "no rating from some dishes");

  // Searching the menu reads the rest of it.
  await partial.type(partial.findByLabel("Search this menu"), "Dish");
  assert.match(partial.text(), /S\$5\.00–S\$12\.00/);
  assert.ok(partial.findByLabel("Rated 4.0 out of 5 from 30 dish ratings"));
  assert.ok(!partial.findByTestId("stall-halal-tag"), "nor from every dish");
  await cleanup();

  dietaryTags = ["halal"];
  const certified = await openStall();
  assert.ok(certified.findByTestId("stall-halal-tag"), "the stall's own tag shows");
});

test("live stall shows the header before its independently retryable menu", async () => {
  const base = getServiceProvider();
  const venue = getDataRepository().getVenueById(STALL);
  const dishes = getDataRepository().listDishesByVenue(STALL);
  assert.ok(venue);
  assert.ok(dishes.length > 0);
  let resolveHeader!: (value: NonNullable<typeof venue>) => void;
  let rejectMenu!: (error: Error) => void;
  const header = new Promise<typeof venue>((resolve) => {
    resolveHeader = resolve;
  });
  const firstMenu = new Promise<never>((_resolve, reject) => {
    rejectMenu = reject;
  });
  const menuCursors: (string | undefined)[] = [];
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: (_id, options) => {
          assert.equal(options?.legacy, false);
          return header;
        },
        getVenue: async () => assert.fail("the legacy stall detail read must not run"),
        listStallMenuPage: (_id, cursor) => {
          menuCursors.push(cursor);
          return menuCursors.length === 1
            ? firstMenu
            : Promise.resolve({ dishes: dishes.slice(0, 1), nextCursor: "page-2" });
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  assert.match(view.text(), /Loading stall/);
  assert.deepEqual(menuCursors, [undefined]);
  getHungryService().discovery.listStallMenuPage = undefined;
  await act(async () => resolveHeader(venue));
  assert.ok(view.findByLabel(`${venue.name}, copy stall name`));
  assert.ok(view.findByLabel("Loading menu"));
  assert.deepEqual(menuCursors, [undefined]);

  await act(async () => rejectMenu(new Error("network request failed")));
  assert.ok(view.findByLabel(`${venue.name}, copy stall name`));
  assert.match(view.text(), /Couldn't load this stall's menu/);
  await view.press(view.findByText("Retry"));
  assert.match(view.text(), /1\+ items/);
  assert.deepEqual(menuCursors, [undefined, undefined], "continuation waits for scroll or filters");
});

test("recent stall and menu snapshots stay visible with independent retry and unknown availability", async () => {
  const base = getServiceProvider();
  const fixtureVenue = getDataRepository().getVenueById(STALL);
  const [fixtureDish] = getDataRepository().listDishesByVenue(STALL);
  assert.ok(fixtureVenue && fixtureDish);
  const venue = {
    ...fixtureVenue,
    isOpen: true,
    operatingHours: "Daily 24 hours",
    openingSchedule: undefined,
  };
  const staleDish = { ...fixtureDish, name: "Previously loaded dish" };
  const freshDish = { ...fixtureDish, name: "Fresh menu dish" };
  let resolveHeader!: (value: typeof venue) => void;
  let resolveMenu!: (value: { dishes: (typeof freshDish)[] }) => void;
  const freshHeader = new Promise<typeof venue>((resolve) => {
    resolveHeader = resolve;
  });
  const freshMenu = new Promise<{ dishes: (typeof freshDish)[] }>((resolve) => {
    resolveMenu = resolve;
  });
  let headerReads = 0;
  const menuCursors: unknown[] = [];
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: () =>
          ++headerReads === 1 ? Promise.resolve({ ...venue, isFallback: true }) : freshHeader,
        getVenueOpeningSchedule: async () => undefined,
        getStallLegacyMenuPage: (_venueId, cursor) => {
          menuCursors.push(cursor);
          return menuCursors.length === 1
            ? Promise.resolve({
                dishes: [staleDish],
                nextCursor: { id: "old-cursor", score: 1 },
                isFallback: true,
              })
            : freshMenu;
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  assert.match(view.text(), /Showing recently loaded stall details/);
  assert.match(view.text(), /Current opening status unavailable/);
  assert.doesNotMatch(view.text(), /Open now|Open 24 hours/);
  assert.match(view.text(), /Current availability is unknown/);
  assert.ok(view.findByText(staleDish.name));
  assert.deepEqual(menuCursors, [undefined], "a stale first page cannot extend the menu");

  await view.press(view.findByLabel("Retry stall details"));
  assert.equal(headerReads, 2);
  assert.ok(view.findByLabel(`${venue.name}, copy stall name`));
  await act(async () => resolveHeader(venue));
  assert.doesNotMatch(view.text(), /Showing recently loaded stall details/);
  assert.match(view.text(), /Current availability is unknown/);

  await view.press(view.findByLabel("Retry menu"));
  assert.ok(view.findByText(staleDish.name), "retry preserves the snapshot while pending");
  await act(async () => resolveMenu({ dishes: [freshDish] }));
  assert.deepEqual(menuCursors, [undefined, undefined]);
  assert.doesNotMatch(view.text(), /Current availability is unknown/);
  assert.ok(view.findByText(freshDish.name));
  assert.equal(view.findByText(staleDish.name), null);
});

test("STALL-X4: the opening schedule is read on its own only when the venue has none", async () => {
  const discovery = getHungryService().discovery;
  const real = await discovery.getVenue(STALL);
  assert.ok(real);
  let scheduleReads = 0;
  override(discovery, "getVenueOpeningSchedule", async () => {
    scheduleReads += 1;
    return undefined;
  });
  const schedule = real.openingSchedule ?? ({ timezone: "Asia/Singapore", weekly: [] } as never);
  // Not in the local cache, so the page waits for the venue read like a Supabase build.
  const id = "venue-x4";
  override(discovery, "getVenue", async () => ({ ...real, id, openingSchedule: schedule }));
  await openStall(id);
  assert.equal(scheduleReads, 0, "get_venue_detail already carried the schedule");
  await cleanup();

  discovery.getVenue = async () => ({ ...real, id, openingSchedule: undefined });
  await openStall(id);
  assert.equal(scheduleReads, 1, "one read when the venue has no schedule");
});

test("STALL-12: See more reviews follows the server's hasMore, even when rows were dropped", async () => {
  const reviews = getHungryService().reviews;
  const firstPage = await reviews.listRecentReviewsPage({ venueId: STALL, limit: 1 });
  assert.ok(firstPage.entries.length > 0, "mock data has a review for this stall");
  override(reviews, "listRecentReviewsPage", async () => ({
    entries: firstPage.entries.slice(0, 1),
    hasMore: true,
    nextCursor: { before: "2026-01-01T00:00:00.000Z", beforeId: "review-x" },
  }));
  const view = await openStall();
  assert.ok(view.findByText("See more reviews"));
});

test("STALL-X6 / R5-STALL-1: an empty Reviews section keeps one inline review action", async () => {
  override(getHungryService().reviews, "listRecentReviewsPage", async () => ({
    entries: [],
    hasMore: false,
  }));
  const view = await openStall();
  assert.match(view.text(), /No community reviews yet/);
  const ctas = view.container.querySelectorAll('[role="button"][aria-label="Write a review"]');
  assert.equal(ctas.length, 1);
  assert.ok(view.findByTestId("stall-inline-review"));
  assert.match(view.text(), /Be the first to review this stall/);
});

// Not saved in the mock account (Tian Tian and Satay Street are).
const UNSAVED_STALL = "venue-ban-mian";

test("STALL-1 + STALL-5: Save says where the stall went, and a guest's Save is finished after sign-in", async () => {
  const requests: string[] = [];
  const view = await render(
    createElement(StallInteractionBar, {
      layout: "sticky",
      stallId: UNSAVED_STALL,
      userId: useProfileStore.getState().profile.id,
      isAuthenticated: false,
      onRequireAuth: (_message: string, action: "save" | "tried") => requests.push(action),
    }),
  );
  await view.press(view.findByLabel("Save this stall"));
  assert.deepEqual(requests, ["save"]);

  await cleanup();
  const signedIn = await render(
    createElement(StallInteractionBar, {
      layout: "sticky",
      stallId: UNSAVED_STALL,
      userId: useProfileStore.getState().profile.id,
    }),
  );
  await signedIn.press(signedIn.findByLabel("Save this stall"));
  assert.match(
    useUIStore.getState().toast?.message ?? "",
    /Saved\. Find it in Profile, Saved, Stalls/,
  );
  assert.equal(useStallInteractionStore.getState().interactions[UNSAVED_STALL]?.isSaved, true);
});

test("STALL-1: Saved > Stalls lists saved stalls; the empty state no longer mentions Follow", async () => {
  const repo = getDataRepository();
  const original = repo.listStallInteractions;
  override(repo, "listStallInteractions", async () => []);
  const empty = await renderScreen(FavouritesScreen as never, { name: "Favourites" });
  await empty.press(empty.findByLabel("Saved stalls"));
  assert.match(empty.text(), /No saved stalls yet/);
  assert.match(empty.text(), /Tap Save on a stall page/);
  assert.doesNotMatch(empty.text(), /Follow/);
  await cleanup();

  // The account's saved stalls (user_stall_interactions.is_saved), not followed stalls.
  repo.listStallInteractions = original;
  useStallInteractionStore.getState()._reset();
  const view = await renderScreen(FavouritesScreen as never, { name: "Favourites" });
  await view.press(view.findByLabel("Saved stalls"));
  assert.ok(view.findByLabel("Open Tian Tian Chicken Rice"));
  assert.doesNotMatch(view.text(), /No saved stalls yet/);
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
  setExperimentFlagSource(source);
  return state;
}

const barProps = (extra: Record<string, unknown>) => ({
  layout: "sticky" as const,
  stallId: STALL,
  userId: useProfileStore.getState().profile.id,
  ...extra,
});

test("the stall toolbar keeps Directions and excludes review writing", async () => {
  const flags = fakeFlags({ stall_bar_cta_v1: "control" });
  const view = await render(
    createElement(StallInteractionBar, barProps({ onDirections: () => {} })),
  );
  assert.equal(view.findByLabel("Write a review"), null);
  assert.ok(view.findByLabel("Directions to this stall"));
  assert.equal(view.findByText("Review"), null);
  assert.equal(flags.exposures, 0);
});

test("retired Directions variant leaves the toolbar directions action usable", async () => {
  fakeFlags({ stall_bar_cta_v1: "directions_cta" });
  const directions: string[] = [];
  const view = await render(
    createElement(StallInteractionBar, barProps({ onDirections: () => directions.push("go") })),
  );
  const cta = view.findByText("Directions");
  assert.ok(cta);
  assert.equal(view.findByLabel("Write a review"), null);
  await view.press(cta);
  assert.deepEqual(directions, ["go"]);
});

test("stall_bar_cta_v1: a bar without Directions never exposes the user", async () => {
  const flags = fakeFlags({ stall_bar_cta_v1: "directions_cta" });
  const view = await render(createElement(StallInteractionBar, barProps({})));
  assert.equal(view.findByLabel("Write a review"), null);
  assert.equal(flags.exposures, 0);
});

test("STALL-15: the photo count never runs past the photos there are", async () => {
  const photos = [
    "https://example.com/a.jpg",
    "https://example.com/b.jpg",
    "https://example.com/c.jpg",
  ];
  const props = { width: 300, height: 200, subject: "Stall" };
  const view = await render(createElement(PhotoPager, { ...props, photos }));
  assert.ok(view.findByLabel("Photo 1 of 3"));
  await view.rerender(createElement(PhotoPager, { ...props, photos: photos.slice(0, 2) }));
  assert.ok(view.findByLabel("Photo 1 of 2"));
});

test("STALL-V5 / STALL-15: the open viewer's counter is clamped when photos drop out", async () => {
  const photos = [1, 2, 3, 4].map((n) => `https://example.com/${n}.jpg`);
  const props = { width: 300, height: 200, subject: "Stall" };
  const view = await render(createElement(PhotoPager, { ...props, photos }));
  await view.press(view.findByLabel("Photo 4 of 4, Stall"));
  assert.match(document.body.textContent ?? "", /4 \/ 4/, "the viewer is open on photo 4");
  await view.rerender(createElement(PhotoPager, { ...props, photos: photos.slice(0, 3) }));
  const text = document.body.textContent ?? "";
  assert.doesNotMatch(text, /4 \/ 3/);
  assert.match(text, /3 \/ 3/);
});

test("STALL-20: a capped report shows the server's words; a network error shows plain words", async () => {
  const supply = getHungryService().supply;
  const params = { venueId: STALL, subjectName: "Tian Tian" };

  override(supply, "submitCatalogCorrection", async () => {
    throw Object.assign(new Error("You have sent a lot of reports today. Try again tomorrow."), {
      code: "54000",
    });
  });
  let view = await renderScreen(ReportProblemScreen as never, { name: "ReportProblem", params });
  await view.press(view.findByLabel("Opening hours are wrong"));
  await view.press(view.findByText("Send report"));
  assert.match(useUIStore.getState().toast?.message ?? "", /a lot of reports today/);
  await cleanup();

  supply.submitCatalogCorrection = async () => {
    throw new TypeError("Network request failed");
  };
  view = await renderScreen(ReportProblemScreen as never, { name: "ReportProblem", params });
  await view.press(view.findByLabel("Opening hours are wrong"));
  await view.press(view.findByText("Send report"));
  assert.equal(
    useUIStore.getState().toast?.message,
    "Couldn't send your report. Check your connection and try again.",
  );
});

test("STALL-V4: after a report, a guest who signed in goes to the stall, others go back", async () => {
  override(getHungryService().supply, "submitCatalogCorrection", async () => undefined);
  const params = { venueId: STALL, subjectName: "Tian Tian" };
  const withStack = (names: string[]) => ({
    ...createFakeNavigation(),
    getState: () => ({
      index: names.length - 1,
      routes: names.map((name, index) => ({ key: `${name}-${index}`, name })),
      key: "root",
      routeNames: names,
      type: "stack",
      stale: false,
    }),
  });

  // Sign-in resets the root to [MainTabs, ReportProblem].
  const fromSignIn = withStack(["MainTabs", "ReportProblem"]);
  let view = await renderScreen(ReportProblemScreen as never, {
    name: "ReportProblem",
    params,
    navigation: fromSignIn as never,
  });
  await view.press(view.findByLabel("Opening hours are wrong"));
  await view.press(view.findByText("Send report"));
  assert.deepEqual(fromSignIn.calls.at(-1), {
    method: "replace",
    args: ["StallDetail", { venueId: STALL }],
  });
  await cleanup();

  const fromStall = withStack(["MainTabs", "StallDetail", "ReportProblem"]);
  view = await renderScreen(ReportProblemScreen as never, {
    name: "ReportProblem",
    params,
    navigation: fromStall as never,
  });
  await view.press(view.findByLabel("Opening hours are wrong"));
  await view.press(view.findByText("Send report"));
  assert.equal(fromStall.calls.at(-1)?.method, "goBack");
});

test("STALL-X7: with nothing to go back to, the stall page goes to the Home tab (Discover)", async () => {
  override(getHungryService().discovery, "getVenue", async () => undefined);
  const navigation = { ...createFakeNavigation(), canGoBack: () => false };
  const view = await renderScreen(StallDetailScreen as never, {
    name: "StallDetail",
    params: { venueId: "venue-missing" },
    navigation: navigation as never,
  });
  await view.press(view.findByText("Go to Home"));
  const call = navigation.calls.find((entry) => entry.method === "navigate");
  assert.deepEqual(call?.args, ["MainTabs", { screen: "Discover" }]);
});

test("STALL-LOC1: tapping the stall name copies it and says Copied", async () => {
  const copied: string[] = [];
  override(Clipboard, "setStringAsync", (async (value: string) => {
    copied.push(value);
    return true;
  }) as typeof Clipboard.setStringAsync);
  const view = await openStall();
  await view.press(view.findByLabel("Tian Tian Chicken Rice, copy stall name"));
  await view.settle();
  assert.deepEqual(copied, ["Tian Tian Chicken Rice"]);
  assert.equal(useUIStore.getState().toast?.message, "Copied");
});

test("STALL-LOC1: a failed copy says so instead of claiming Copied", async () => {
  override(Clipboard, "setStringAsync", (async () => {
    throw new Error("clipboard unavailable");
  }) as typeof Clipboard.setStringAsync);
  const view = await openStall();
  await view.press(view.findByLabel("Tian Tian Chicken Rice, copy stall name"));
  await view.settle();
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't copy/);
});

test("STALL-LOC2 / R5-STALL-6: the subtitle opens the stall in Google Maps by name, not its coordinates", async () => {
  const opened: string[] = [];
  override(Linking, "openURL", async (url: string) => {
    opened.push(url);
  });
  const view = await openStall();
  const row = view.findByLabel(/^Directions to Tian Tian Chicken Rice, /);
  assert.ok(row, "the subtitle is a Directions button");
  // Centre and unit only: no postcode, and the stall name is not repeated in the subtitle.
  const shown = (row.getAttribute("aria-label") ?? "").replace(
    /^Directions to Tian Tian Chicken Rice, /,
    "",
  );
  assert.doesNotMatch(shown, /Singapore \d{6}|\d{6}/);
  assert.doesNotMatch(shown, /Tian Tian Chicken Rice/);
  await view.press(row);
  assert.equal(opened.length, 1);
  const query = new URL(opened[0]).searchParams.get("query") ?? "";
  assert.match(query, /^Tian Tian Chicken Rice/, "searches by the stall name first");
  assert.doesNotMatch(query, /^-?\d+\.\d+,-?\d+\.\d+$/, "never a bare coordinate pair");
});

test("stall detail presents a published unit, related stalls and a verified cleaning closure", async () => {
  override(getHungryService().discovery, "getStallRefinements", async (id) => {
    assert.equal(id, STALL);
    return {
      neighbors: [
        {
          id: "venue-neighbor",
          name: "Neighbouring stall",
          unitNumber: "#01-02",
          logoUrl: "https://cdn.example.com/logos/neighbor.png",
          rating: 4.7,
        },
      ],
      startHere: [
        {
          id: "venue-start",
          name: "Stall with a menu",
          unitNumber: "#01-03",
          logoUrl: "https://cdn.example.com/logos/start.png",
          rating: 4.5,
        },
      ],
      cleaningUntil: new Date(Date.now() + 60_000).toISOString(),
      includesCardMetadata: true,
    };
  });
  const view = await openStall();
  assert.ok(view.container.querySelector('[data-testid="stall-prominent-unit"]'));
  assert.ok(view.findByText(/^Also at /));
  assert.ok(view.findByText(/^Stalls with menus at /));
  assert.ok(view.findByText("Neighbouring stall"));
  assert.ok(view.findByText("Stall with a menu"));
  assert.ok(
    view.container.querySelector('[data-uri="https://cdn.example.com/logos/neighbor.png"]'),
  );
  assert.ok(view.container.querySelector('[data-uri="https://cdn.example.com/logos/start.png"]'));
  assert.ok(view.findByLabel("Rated 4.7"));
  assert.ok(view.findByLabel("Rated 4.5"));
  assert.ok(view.findByText("Closed for cleaning"));
});

test("related stalls enrich missing logos and ratings via batched getVenuesByIds when RPC predates metadata", async () => {
  const base = getServiceProvider();
  const venue = getDataRepository().getVenueById(STALL);
  assert.ok(venue);
  const batchedIds: string[][] = [];

  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: async () => venue,
        getStallRefinements: async () => ({
          neighbors: [{ id: "venue-legacy-n", name: "Legacy Neighbour", unitNumber: "#01-09" }],
          startHere: [{ id: "venue-legacy-s", name: "Legacy Starter", unitNumber: "#01-10" }],
          includesCardMetadata: false,
        }),
        getVenuesByIds: async (ids: string[]) => {
          batchedIds.push(ids);
          return [
            {
              ...venue,
              id: "venue-legacy-n",
              name: "Legacy Neighbour",
              logoUrl: "https://cdn.example.com/logos/legacy-n.png",
              googleRating: 4.4,
            },
            {
              ...venue,
              id: "venue-legacy-s",
              name: "Legacy Starter",
              logoUrl: "https://cdn.example.com/logos/legacy-s.png",
              googleRating: 4.8,
            },
          ];
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await view.settle();

  assert.equal(batchedIds.length, 1);
  assert.deepEqual(batchedIds[0].sort(), ["venue-legacy-n", "venue-legacy-s"]);
  assert.ok(
    view.container.querySelector('[data-uri="https://cdn.example.com/logos/legacy-n.png"]'),
  );
  assert.ok(
    view.container.querySelector('[data-uri="https://cdn.example.com/logos/legacy-s.png"]'),
  );
  assert.ok(view.findByLabel("Rated 4.4"));
  assert.ok(view.findByLabel("Rated 4.8"));
});

test("chain stalls show Other outlets near the top and navigate to sibling outlets", async () => {
  const venue = getDataRepository().getVenueById(STALL);
  assert.ok(venue);
  const originalName = venue.name;
  venue.name = "Tian Tian Chicken Rice (Maxwell)";
  restores.push(() => {
    venue.name = originalName;
  });

  let searchCalled = 0;
  const base = getServiceProvider();
  setServiceProvider({
    ...base,
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        searchVenuesByLocation: async () => {
          searchCalled += 1;
          return [
            { ...venue },
            {
              ...venue,
              id: "venue-tian-tian-bedok",
              name: "Tian Tian Chicken Rice (Bedok)",
              buildingId: venue.buildingId,
              unitNumber: "#01-88",
              isOpen: true,
            },
          ];
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  await view.settle();

  assert.ok(searchCalled > 0, `expected searchVenuesByLocation call, got ${searchCalled}`);
  assert.ok(view.findByText("Other outlets"), "shows Other outlets section");
  const siblingButton = view.findByLabel(/Open Tian Tian Chicken Rice \(Bedok\)/);
  assert.ok(siblingButton, "renders sibling outlet card");
  await view.press(siblingButton);
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "push",
    args: ["StallDetail", { venueId: "venue-tian-tian-bedok" }],
  });
});

test("other outlets say Open or Closed from their hours, never from the stored flag", async () => {
  const base = getServiceProvider();
  const venue = getDataRepository().getVenueById(STALL);
  assert.ok(venue);
  const current = { ...venue, name: "Tian Tian Chicken Rice (Maxwell)" };
  const outlet = (id: string, isOpen: boolean, operatingHours: string) => ({
    ...venue,
    id,
    name: `Tian Tian Chicken Rice (${id})`,
    isOpen,
    operatingHours,
    openingSchedule: undefined,
    closureNotice: undefined,
    closedUntil: undefined,
  });
  const asked: string[][] = [];
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      discovery: {
        ...base.service.discovery,
        getStallHeader: async () => current,
        searchVenuesByLocation: async () => [
          outlet("Shut", true, "Daily closed"),
          outlet("Unread", true, ""),
        ],
        getVenuesByIds: async (ids: string[]) => {
          asked.push(ids);
          return [outlet("Unread", false, "Daily 24 hours")];
        },
      },
    },
  });
  restores.push(() => setServiceProvider(base));

  const view = await openStall();
  await view.settle();
  const card = (id: string) => view.findByLabel(new RegExp(`Open Tian Tian Chicken Rice \\(${id}`));
  assert.match(card("Shut")?.textContent ?? "", /Closed/);
  assert.match(card("Unread")?.textContent ?? "", /Open/);
  assert.deepEqual(asked.at(-1), ["Unread"], "one read, only for outlets without hours");
});

test("stall menu filters and groups by actual menu sections instead of preset Chicken/Seafood/Rice guesses", async () => {
  const existing = getDataRepository().listDishesByVenue(STALL);
  assert.ok(existing.length >= 2);
  const savedFlags = existing.map((dish) => dish.availabilityFlags);
  existing[0].availabilityFlags = ["section:Chef Specials"];
  existing[1].availabilityFlags = ["section:Seafood Grill"];
  for (let i = 2; i < existing.length; i += 1) {
    existing[i].availabilityFlags = [];
  }
  restores.push(() => {
    existing.forEach((dish, i) => {
      dish.availabilityFlags = savedFlags[i];
    });
  });

  const view = await openStall();
  await view.settle();

  assert.ok(
    view.findByLabel("Menu section Chef Specials"),
    "renders actual Chef Specials section pill",
  );
  assert.ok(
    view.findByLabel("Menu section Seafood Grill"),
    "renders actual Seafood Grill section pill",
  );
  assert.equal(view.findByLabel("Menu section Rice"), null, "never invents preset Rice filter");
  assert.equal(
    view.findByLabel("Menu section Chicken"),
    null,
    "never invents preset Chicken filter",
  );
  await view.press(view.findByLabel("Menu section Chef Specials"));
  assert.ok(view.findByText(existing[0].name));
  assert.equal(view.findByText(existing[1].name), null);
});

// ─── What the card already knew, while the stall loads ────────────────────────────────

const CARD = {
  name: "Card Laksa",
  imageUrl: "https://cdn.example.sg/card-laksa.jpg",
  locationName: "Maxwell Food Centre",
};
const openFromCard = (prefill: unknown) =>
  renderScreen(StallDetailScreen as never, {
    name: "StallDetail",
    params: { venueId: "venue-not-cached", prefill },
  });
const cardPhoto = (root: ParentNode) => root.querySelector(`[data-uri="${CARD.imageUrl}"]`);

test("a stall opened from a card shows its name, photo and place while it loads, and no claims", async () => {
  override(getHungryService().discovery, "getVenue", () => new Promise(() => undefined));
  const view = await openFromCard({
    ...CARD,
    // Even if a card's param carried these, the page must not state them before the live answer.
    isOpen: true,
    halalStatus: "yes",
    rating: 4.8,
  });
  assert.match(view.text(), /Card Laksa/);
  assert.match(view.text(), /Maxwell Food Centre/);
  assert.match(view.text(), /Loading stall/);
  assert.ok(cardPhoto(view.container), "the card's photo is up");
  assert.doesNotMatch(view.text(), /open|closed|halal|vegetarian|4\.8|review/i);
  await view.press(view.findByLabel("Go back"));
  assert.ok(view.navigation.calls.some((call) => call.method === "goBack"));
});

test("a withdrawn stall replaces the card's name and photo with Stall not found", async () => {
  override(getHungryService().discovery, "getVenue", async () => undefined);
  const view = await openFromCard(CARD);
  assert.match(view.text(), /Stall not found/);
  assert.doesNotMatch(view.text(), /Card Laksa|Maxwell/);
  assert.equal(cardPhoto(view.container), null);
});

test("a failed read replaces the card's name and photo with the retry page", async () => {
  override(getHungryService().discovery, "getVenue", async () => {
    throw new TypeError("Network request failed");
  });
  const view = await openFromCard(CARD);
  assert.match(view.text(), /Couldn't load this stall/);
  assert.doesNotMatch(view.text(), /Card Laksa|Maxwell/);
  assert.equal(cardPhoto(view.container), null);
});

test("the live answer replaces what the card said", async () => {
  const live = getDataRepository().getVenueById(STALL)!;
  override(getHungryService().discovery, "getVenue", async () => ({
    ...live,
    id: "venue-not-cached",
    name: "Renamed Laksa",
  }));
  const view = await openFromCard(CARD);
  assert.match(view.text(), /Renamed Laksa/);
  assert.doesNotMatch(view.text(), /Card Laksa/);
});

for (const [from, prefill] of [
  ["a link", undefined],
  ["a link with a made-up prefill", "[object Object]"],
] as const) {
  test(`a stall opened from ${from} shows the plain loading page`, async () => {
    override(getHungryService().discovery, "getVenue", () => new Promise(() => undefined));
    const view = await openFromCard(prefill);
    assert.match(view.text(), /Loading stall/);
    assert.doesNotMatch(view.text(), /object/);
    assert.equal(view.container.querySelector("[data-uri]"), null);
  });
}
