// Dish page behaviour: refresh on return, the Tried follow-up experiment, review cards and
// reading order. Run with `node scripts/test-render.mjs <this file>`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { DishDetailScreenV2 } from "@/app/screens/detail/DishDetailScreenV2";
import { noteReviewWritten } from "@/features/review/reviewWrites";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import {
  resetExperimentSession,
  setExperimentFlagSource,
  setExperimentOverride,
  clearExperimentOverrides,
  type ExperimentFlagSource,
} from "@/lib/experiments/experiments";
import type { HungryService, RecentReviewFeedEntry } from "@/lib/services/types";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { cleanup, createFakeNavigation, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DishDetail, Review } from "@/types/domain";

const { window } = globalThis as unknown as { window: Window & typeof globalThis };

let restores: (() => void)[] = [];

beforeEach(async () => {
  await enterScenario("user");
  clearTrackedAnalyticsEvents();
});
afterEach(async () => {
  await cleanup();
  for (const restore of restores.reverse()) restore();
  restores = [];
  setExperimentFlagSource(undefined);
  clearExperimentOverrides();
  resetExperimentSession();
});

function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

function review(id: string, authorId: string | undefined, authorName = "Mei Ling"): Review {
  return {
    id,
    authorId,
    authorName,
    rating: 4,
    text: `Review ${id}`,
    createdAt: "2026-10-20T10:00:00.000Z",
    photos: [],
    tags: [],
  } as unknown as Review;
}

/** A dish that nobody has reviewed and this diner has not tried. */
function pickDish(): DishDetail {
  const dish = getDataRepository().listPopularNearby()[0];
  const profile = useProfileStore.getState().profile;
  useProfileStore.setState({
    profile: {
      ...profile,
      reviewedDishIds: profile.reviewedDishIds.filter((id) => id !== dish.id),
    },
  });
  return dish;
}

/** Reviews served by the stub; change `current` to change what the next read returns. */
function stubReviews(initial: Review[]) {
  const state = { current: initial, calls: 0 };
  stub(getHungryService().reviews, "listRecentReviews", (async () => {
    state.calls += 1;
    return state.current.map((entry) => ({ review: entry }) as RecentReviewFeedEntry);
  }) as never);
  return state;
}

function focusableNavigation() {
  const navigation = createFakeNavigation();
  const listeners = new Map<string, Set<() => void>>();
  const nav = Object.assign(navigation, {
    addListener: (event: string, callback: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(callback);
      return () => listeners.get(event)?.delete(callback);
    },
  });
  const emit = async (event: string) => {
    await act(async () => {
      listeners.get(event)?.forEach((callback) => callback());
    });
  };
  return { navigation: nav, emit };
}

function fakeFlags(flags: Record<string, string>) {
  const state = { exposures: [] as string[] };
  const source: ExperimentFlagSource = {
    peek: (key) => flags[key],
    expose: (key) => {
      state.exposures.push(key);
      return flags[key];
    },
    hasLoaded: () => true,
    onChange: () => () => undefined,
  };
  setExperimentFlagSource(source);
  return state;
}

async function openDish(view?: { navigation?: ReturnType<typeof createFakeNavigation> }) {
  const dish = pickDish();
  const rendered = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home_rail" },
    navigation: view?.navigation,
  });
  return { dish, view: rendered };
}

function stubTried() {
  const calls: [string, boolean][] = [];
  const original = useProfileStore.getState().setDishTried;
  useProfileStore.setState({
    setDishTried: async (dishId, tried) => {
      calls.push([dishId, tried]);
      return true;
    },
  });
  restores.push(() => useProfileStore.setState({ setDishTried: original }));
  return calls;
}

const triedButton = (view: RenderResult) => view.findByLabel("Tried");

test("returning to the dish page reloads its reviews and the dish (DISH-1, X6)", async () => {
  const reviews = stubReviews([]);
  let dishReads = 0;
  const discovery = getHungryService().discovery;
  const getDish = discovery.getDish.bind(discovery);
  stub(discovery, "getDish", (async (id: string) => {
    dishReads += 1;
    return getDish(id);
  }) as never);
  const { navigation, emit } = focusableNavigation();
  const { view } = await openDish({ navigation });
  assert.equal(reviews.calls, 1);

  // The diner writes a review in the editor, then comes back to the still-mounted page.
  reviews.current = [review("r-new", useProfileStore.getState().profile.id, "Wei Ming")];
  noteReviewWritten();
  await emit("blur");
  await emit("focus");
  await view.settle();

  assert.equal(reviews.calls, 2, "reviews are read again on return");
  assert.ok(dishReads >= 1, "the dish is read again even with a warm cache");
  assert.match(view.text(), /Review r-new/);
});

test("dish_viewed says where the dish was opened from (DISH-13)", async () => {
  stubReviews([]);
  const { dish } = await openDish();
  const viewed = getTrackedAnalyticsEvents().find((event) => event.event === "dish_viewed");
  assert.equal(viewed?.properties.dish_id, dish.id);
  assert.equal(viewed?.properties.source, "home_rail");
});

test("TriedFollowUp: a Tried mark shows the control popup (dish_tried_prompt_v1)", async () => {
  stubReviews([]);
  stubTried();
  setExperimentOverride("dish_tried_prompt_v1", "control");
  const { view } = await openDish();
  assert.doesNotMatch(view.text(), /You tried /);

  await view.press(triedButton(view));
  assert.match(view.text(), /You tried /);
  // DISH-X5: the popup body scrolls, so its buttons stay reachable at large text.
  assert.ok(view.findByTestId("tried-prompt-scroll"));
  assert.ok(getTrackedAnalyticsEvents().some((event) => event.event === "tried_prompt_shown"));

  await view.press(view.findByText("Not now"));
  assert.doesNotMatch(view.text(), /You tried /);
  assert.ok(getTrackedAnalyticsEvents().some((event) => event.event === "tried_prompt_dismissed"));
});

test("the toast_cta variant shows no popup and the Reviews section asks for a rating", async () => {
  stubReviews([]);
  stubTried();
  setExperimentOverride("dish_tried_prompt_v1", "toast_cta");
  const { view } = await openDish();
  assert.ok(view.findByTestId("dish-inline-review"));

  await view.press(triedButton(view));
  assert.doesNotMatch(view.text(), /You tried /);
  assert.ok(view.findByLabel("Add a rating or photo"));
});

test("two Tried taps in one frame write once (DISH-20)", async () => {
  stubReviews([]);
  const calls = stubTried();
  const { view } = await openDish();
  const button = triedButton(view);
  assert.ok(button);
  await act(async () => {
    for (let tap = 0; tap < 2; tap += 1) {
      button.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    }
  });
  await view.settle();
  assert.equal(calls.length, 1);
});

test("each review has one author stop and a visible report control (DISH-X7, X3)", async () => {
  stubReviews([review("r1", "user-a"), review("r2", undefined, "Seeded Diner")]);
  const { view } = await openDish();
  const authorLinks = Array.from(
    document.body.querySelectorAll('[aria-label="Open Mei Ling\'s profile"]'),
  );
  assert.equal(authorLinks.length, 1, "avatar and name are one stop");
  assert.equal(view.findByLabel("Open Seeded Diner's profile"), null, "no link without an account");
  assert.ok(view.findByLabel("Report or block, review by Mei Ling"));
  assert.ok(view.findByLabel("Report or block, review by Seeded Diner"));
});

test("the back button comes first for screen readers (DISH-9)", async () => {
  stubReviews([]);
  const { dish, view } = await openDish();
  const html = view.html();
  const back = html.indexOf('aria-label="Go back"');
  const name = html.indexOf(`>${dish.name}<`);
  assert.ok(back >= 0 && name >= 0);
  assert.ok(back < name, "Go back is before the dish name in the tree");
});

test("a short description is plain text, not a button (DISH-22); copy is sentence case (DISH-21)", async () => {
  stubReviews([]);
  const dish = pickDish();
  const repository = getDataRepository();
  const original = repository.getDishById.bind(repository);
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found && id === dish.id
      ? { ...found, description: "Poached chicken.", mustOrder: true }
      : found;
  }) as never);
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id },
  });
  const description = view.findByText("Poached chicken.");
  assert.ok(description);
  assert.equal(description.closest('[role="button"]'), null);
  assert.doesNotMatch(view.text(), /MUST ORDER/);
  assert.match(view.text(), /Must order/);
});

// ─── Round-three post-verify (DISH-V7) ─────────────────────────────

test("Not now keeps the popup's stars and taste words as a review draft (DISH-V7)", async () => {
  stubReviews([]);
  stubTried();
  setExperimentOverride("dish_tried_prompt_v1", "control");
  useReviewDraftStore.getState().resetDraft();
  const { dish, view } = await openDish();
  await view.press(triedButton(view));
  await view.press(view.findByTestId("star-4"));
  await view.press(view.findByText("Not now"));
  const { draft } = useReviewDraftStore.getState();
  assert.equal(draft.selectedDishId, dish.id);
  assert.equal(draft.rating, 4);
});

// ─── Live (Supabase) builds ───────────────────────────────────────────────────

/**
 * Switches to a "supabase" provider whose discovery reads come from `discovery`, and whose
 * repository records every dish/stall read (each one would start a full-table download).
 */
function stubLiveDishReads(discovery: Partial<HungryService["discovery"]>) {
  const base = getServiceProvider();
  const repositoryReads: string[] = [];
  const watched = new Set(["getDishById", "getVenueById", "listDishesByVenue"]);
  const repository = new Proxy(base.repository, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function" || !watched.has(String(property))) return value;
      return (...args: unknown[]) => {
        repositoryReads.push(String(property));
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  const service = { ...base.service, discovery: { ...base.service.discovery, ...discovery } };
  setServiceProvider({ ...base, mode: "supabase", service, repository });
  return repositoryReads;
}

test("live dish details paint before the stall header and use one related menu page", async () => {
  stubReviews([]);
  const dish = pickDish();
  const venue = getDataRepository().getVenueById(dish.venueId);
  const calls: string[] = [];
  let resolveDish!: (value: DishDetail) => void;
  let resolveVenue!: (value: typeof venue) => void;
  const dishRead = new Promise<DishDetail>((resolve) => {
    resolveDish = resolve;
  });
  const venueRead = new Promise<typeof venue>((resolve) => {
    resolveVenue = resolve;
  });
  const repositoryReads = stubLiveDishReads({
    getDishDetail: () => {
      calls.push("dish");
      return dishRead;
    },
    getStallHeader: () => {
      calls.push("stall");
      return venueRead;
    },
    listStallMenuPage: async (_id, cursor) => {
      assert.equal(cursor, undefined);
      calls.push("menu");
      return { dishes: [dish], nextCursor: "next-page" };
    },
    listDishesByVenue: async () => assert.fail("the rail must not load the whole menu"),
    getVenueOpeningSchedule: async () => undefined,
    getPublicMerchantProfile: async () => undefined,
  });
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: {
      dishId: dish.id,
      source: "home",
      prefill: { name: dish.name, venueId: dish.venueId },
    },
  });
  assert.deepEqual(calls, ["dish"], "prefill does not start stall requests");
  await act(async () => resolveDish(dish));
  assert.ok(view.findByText(dish.name), "the dish renders from the service read");
  assert.deepEqual(calls, ["dish", "stall"]);
  await act(async () => resolveVenue(venue));
  assert.deepEqual(calls, ["dish", "stall", "menu"]);
  assert.deepEqual(repositoryReads, [], "no synchronous repository read on live data");
});

for (const outcome of ["missing", "failed"] as const) {
  test(`an initial dish response cannot overwrite a ${outcome} refresh`, async () => {
    stubReviews([]);
    const dish = pickDish();
    const reads: {
      resolve: (result: DishDetail | undefined) => void;
      reject: (error: Error) => void;
    }[] = [];
    stubLiveDishReads({
      getDishDetail: () =>
        new Promise<DishDetail | undefined>((resolve, reject) => reads.push({ resolve, reject })),
    });
    const { navigation, emit } = focusableNavigation();
    const { view } = await openDish({ navigation });
    assert.match(view.text(), /Loading dish details/);
    assert.equal(reads.length, 1);

    await emit("blur");
    await emit("focus");
    assert.equal(reads.length, 2);
    const result = outcome === "missing" ? /We can't find this dish/ : /Couldn't load this dish/;
    await act(async () => {
      if (outcome === "missing") reads[1].resolve(undefined);
      else reads[1].reject(new Error("Network request failed"));
    });
    assert.match(view.text(), result);
    assert.doesNotMatch(view.text(), /Loading dish details/);

    await act(async () => reads[0].resolve(dish));
    assert.match(view.text(), result);
    assert.equal(view.findByText(dish.name), null);
  });
}

test("a strict missing result cannot reopen the dish from the card's prefill", async () => {
  stubReviews([]);
  stubLiveDishReads({ getDishDetail: async () => undefined });
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: {
      dishId: "archived-dish",
      source: "search",
      prefill: { name: "Previously visible dish", venueId: "previous-stall" },
    },
  });
  assert.match(view.text(), /We can't find this dish/);
  assert.doesNotMatch(view.text(), /Previously visible dish/);
  assert.equal(
    view.navigation.calls.some((call) => call.method === "replace"),
    false,
  );
});

test("a missing dish and a failed read keep the dish page's own states", async () => {
  stubReviews([]);
  stubLiveDishReads({ getDish: async () => undefined });
  let view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: "gone-dish" },
  });
  assert.match(view.text(), /We can't find this dish/);
  assert.equal(view.navigation.calls.filter((call) => call.method === "replace").length, 0);
  await cleanup();

  stubLiveDishReads({
    getDish: async () => {
      throw new Error("Couldn't load this dish.");
    },
  });
  view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: "offline-dish" },
  });
  assert.match(view.text(), /Couldn't load this dish/);
  assert.equal(
    view.navigation.calls.filter((call) => call.method === "replace").length,
    0,
    "a network failure offers Try again",
  );
});

// ─── Rails with no photos (R4-STALL-5 shared item) ────────────────────────────────────────

test("a 'More from' rail with no photos at all gives every sibling the same no-photo tile", async () => {
  stubReviews([]);
  const dish = pickDish();
  const siblings = getDataRepository()
    .listDishesByVenue(dish.venueId)
    .filter((candidate) => candidate.id !== dish.id);
  assert.ok(siblings.length > 0, "the stall has other dishes");
  stub(getDataRepository(), "listDishesByVenue", (() => [
    dish,
    ...siblings.map((sibling) => ({ ...sibling, imageUrl: "", gallery: [] })),
  ]) as never);
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
  assert.match(view.text(), /More from/);
  assert.ok(
    view.findByLabel(new RegExp(`^Open ${siblings[0].name}`)),
    "the sibling is still listed as a card",
  );
  // Every rail card keeps the photo area, so cards are one size on Home, stall and dish pages.
  assert.ok(
    view.findByLabel(`${siblings[0].name}, no photo yet`),
    "a card without a photo shows the no-photo tile",
  );
});

test("inline stars write one review and pass its identity to the follow-up composer", async () => {
  stubReviews([]);
  const submissions: Parameters<HungryService["reviews"]["submitReview"]>[0][] = [];
  stub(getHungryService().reviews, "submitReview", async (draft) => {
    submissions.push(draft);
    return { portfolioPostId: null };
  });
  const { dish, view } = await openDish();
  const stars = view.findByLabel("Rate 4 stars");
  await view.press(stars);
  assert.equal(submissions.length, 1);
  const [{ clientReviewId }] = submissions;
  assert.ok(clientReviewId);
  assert.equal(submissions[0].rating, 4);
  assert.equal(submissions[0].text, "");
  assert.deepEqual(submissions[0].photos, []);

  await view.press(view.findByText("Add words or a photo"));
  const call = view.navigation.calls.find(({ args }) => args[0] === "ReviewStack");
  assert.deepEqual(call?.args, [
    "ReviewStack",
    {
      screen: "ReviewMain",
      params: {
        venueId: dish.venueId,
        dishId: dish.id,
        existingReviewId: clientReviewId,
        initialRating: 4,
      },
    },
  ]);
});

// ─── Package 1.6: real dish photos, review-photo hero fallback, labelled placeholders & 480w thumbs ───

test("PKG-1.6: zero-photo dish promotes public review photo with attribution; own dish photo never shows review attribution", async () => {
  const dish = pickDish();
  const repository = getDataRepository();
  const original = repository.getDishById.bind(repository);

  stubReviews([
    {
      ...review("r-photo", "user-mei", "Mei Ling"),
      photos: ["https://cdn.hungry.sg/reviews/mei-laksa.1600w.jpg"],
      photoThumbnails: ["https://cdn.hungry.sg/reviews/mei-laksa.480w.jpg"],
    },
  ]);

  // 1) Zero own photos -> public review photo stands in with "Photo by Mei Ling" badge,
  // while review strips load the 480w thumbnail URI.
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found && id === dish.id ? { ...found, imageUrl: "", gallery: [] } : found;
  }) as never);

  const zeroOwnView = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
  assert.equal(zeroOwnView.findByTestId("dish-hero-placeholder"), null);
  const badge = zeroOwnView.findByTestId("dish-hero-photo-attribution");
  assert.ok(badge, "hero shows source attribution when review photo stands in");
  assert.match(badge.textContent ?? "", /Photo by Mei Ling/);

  const uris = Array.from(
    zeroOwnView.container.querySelectorAll('[data-stub="expo-image.Image"]'),
  ).map((el) => el.getAttribute("data-uri"));
  assert.ok(
    uris.includes("https://cdn.hungry.sg/reviews/mei-laksa.1600w.jpg"),
    "hero renders full-res review photo",
  );
  assert.ok(
    uris.includes("https://cdn.hungry.sg/reviews/mei-laksa.480w.jpg"),
    "review strip tiles render 480w thumbnail",
  );
  await cleanup();

  // 2) Merchant/operator dish photo present -> leads without review attribution.
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found && id === dish.id
      ? { ...found, imageUrl: "https://cdn.hungry.sg/field-kit/jw-01/laksa.1600w.jpg", gallery: [] }
      : found;
  }) as never);

  const ownPhotoView = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
  assert.equal(ownPhotoView.findByTestId("dish-hero-photo-attribution"), null);
});

test("PKG-1.6: zero-photo dish with no review photos shows 'No photo yet' and 'Add photo' CTA", async () => {
  stubReviews([]);
  const dish = pickDish();
  const repository = getDataRepository();
  const original = repository.getDishById.bind(repository);
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found && id === dish.id ? { ...found, imageUrl: "", gallery: [] } : found;
  }) as never);

  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
  assert.ok(view.findByTestId("dish-hero-placeholder"));
  assert.ok(view.findByText("No photo yet"));
  const addPhotoButton = view.findByTestId("dish-hero-add-photo");
  assert.ok(addPhotoButton);
  await view.press(addPhotoButton);
  assert.deepEqual(view.navigation.calls.find((call) => call.method === "navigate")?.args, [
    "Post",
    { dishId: dish.id, venueId: dish.venueId },
  ]);
});

test("PKG-1.6: switching from dish A to photo-less dish B never leaks dish A's review photo into dish B's hero", async () => {
  const repository = getDataRepository();
  const [dishA, dishB] = repository.listPopularNearby();
  assert.ok(dishA && dishB && dishA.id !== dishB.id);
  const original = repository.getDishById.bind(repository);
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found ? { ...found, imageUrl: "", gallery: [] } : found;
  }) as never);

  stub(getHungryService().reviews, "listRecentReviews", (async (params?: {
    dishIds?: string[];
  }) => {
    if (params?.dishIds?.[0] === dishA.id) {
      return [
        {
          review: {
            ...review("r-a", "user-a", "Dish A Reviewer"),
            photos: ["https://cdn.hungry.sg/reviews/dish-a-only.jpg"],
          },
        } as RecentReviewFeedEntry,
      ];
    }
    throw new Error("reviews network failed");
  }) as never);

  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dishA.id, source: "home" },
  });
  assert.match(
    view.findByTestId("dish-hero-photo-attribution")?.textContent ?? "",
    /Dish A Reviewer/,
  );

  const { createElement } = await import("react");
  await view.rerender(
    createElement(DishDetailScreenV2 as never, {
      navigation: view.navigation as never,
      route: {
        key: "DishDetail",
        name: "DishDetail",
        params: { dishId: dishB.id, source: "home" },
      } as never,
    }),
  );
  assert.equal(view.findByTestId("dish-hero-photo-attribution"), null);
  assert.ok(view.findByTestId("dish-hero-placeholder"));
});

test("a stall read that carried the schedule column is not followed by a schedule read", async () => {
  stubReviews([]);
  const dish = pickDish();
  const venue = getDataRepository().getVenueById(dish.venueId);
  assert.ok(venue);
  const scheduleReads: string[] = [];
  for (const scheduleRead of [true, false]) {
    scheduleReads.length = 0;
    stubLiveDishReads({
      getDishDetail: async () => dish,
      getStallHeader: async () => ({
        ...venue,
        openingSchedule: undefined,
        ...(scheduleRead ? { openingScheduleRead: true as const } : {}),
      }),
      listStallMenuPage: async () => ({ dishes: [dish] }),
      getVenueOpeningSchedule: async (id: string) => {
        scheduleReads.push(id);
        return undefined;
      },
      getPublicMerchantProfile: async () => undefined,
    });
    const view = await renderScreen(DishDetailScreenV2 as never, {
      name: "DishDetail",
      params: { dishId: dish.id, source: "home" },
    });
    await view.settle();
    assert.ok(view.findByText(dish.name));
    assert.deepEqual(
      scheduleReads,
      scheduleRead ? [] : [dish.venueId],
      scheduleRead
        ? "the stall has no schedule, and the stall read already said so"
        : "a read without the column still asks for the schedule",
    );
    await view.unmount();
  }
});

test("the dish bar leads with Directions, the diet notice is in words and nothing claims a fit", async () => {
  stubReviews([]);
  const dish = pickDish();
  const repository = getDataRepository();
  const original = repository.getDishById.bind(repository);
  stub(repository, "getDishById", ((id: string) => {
    const found = original(id);
    return found && id === dish.id
      ? { ...found, dietaryFlags: [], halalStatus: "unknown", tasteConfidence: 0 }
      : found;
  }) as never);
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["pork_free"] },
  }));
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id },
  });
  await view.settle();
  assert.match(view.findByTestId("dish-detail-directions")?.textContent ?? "", /Directions/);
  assert.match(
    view.findByTestId("dish-detail-dietary-warning")?.textContent ?? "",
    /\(Pork-free\)/,
  );
  assert.match(view.text(), /Halal not confirmedAsk the stall before you order\./);
  assert.equal(view.findByTestId("dish-palate-recommendation"), null);
  assert.ok(view.findByTestId("dish-preference-question"));
});

test("the stars wait until the diner's own review has been looked for", async () => {
  let offline = true;
  const own = review("own", useProfileStore.getState().profile.id, "Me");
  stub(getHungryService().reviews, "listRecentReviews", (async () => {
    if (offline) throw new Error("offline");
    return [{ review: own }];
  }) as never);
  const { view } = await openDish();
  await view.settle();
  assert.ok(!view.findByLabel("Rate 4 stars"), "unknown yet: a second review is not offered");
  offline = false;
  await view.press(view.findByLabel(/try again|retry/i) ?? view.findByText(/try again|retry/i));
  await view.settle();
  assert.ok(!view.findByLabel("Rate 4 stars"), "already reviewed");
});

test("a star rating marks the dish as tried", async () => {
  stubReviews([]);
  stub(getHungryService().reviews, "submitReview", (async () => ({ id: "r-quick" })) as never);
  const { dish, view } = await openDish();
  assert.ok(!useProfileStore.getState().profile.reviewedDishIds.includes(dish.id));
  await view.press(view.findByLabel("Rate 4 stars"));
  await view.settle();
  assert.ok(useProfileStore.getState().profile.reviewedDishIds.includes(dish.id));
});

test("the distance is from the diner to the stall, never the dish's stored number", async () => {
  stubReviews([]);
  const dish = pickDish();
  const repository = getDataRepository();
  const getDish = repository.getDishById.bind(repository);
  stub(repository, "getDishById", ((id: string) => {
    const found = getDish(id);
    return found && id === dish.id ? { ...found, distanceMeters: 777 } : found;
  }) as never);
  const venue = repository.getVenueById(dish.venueId);
  assert.ok(venue);
  const getVenue = repository.getVenueById.bind(repository);
  stub(repository, "getVenueById", ((id: string) =>
    id === dish.venueId ? { ...venue, latitude: 1.3, longitude: 103.8 } : getVenue(id)) as never);
  const before = useLocationStore.getState();
  restores.push(() => useLocationStore.setState(before));
  const label = async () => {
    const view = await renderScreen(DishDetailScreenV2 as never, {
      name: "DishDetail",
      params: { dishId: dish.id },
    });
    const text = view.findByLabel(/^Open .* stall details$/)?.textContent ?? "";
    await cleanup();
    return text;
  };

  // 0.02 degrees of latitude is about 2.2 km.
  useLocationStore.setState({
    permission: "granted",
    currentLocation: { latitude: 1.32, longitude: 103.8 },
  });
  assert.match(await label(), /2\.2km away/);

  useLocationStore.setState({ permission: "denied", manualCoordinate: undefined });
  assert.doesNotMatch(await label(), /away/, "no distance without the diner's location");
});

test("stall card shows the stall logo instead of a generic pin", async () => {
  stubReviews([]);
  const dish = pickDish();
  const venue = getDataRepository().getVenueById(dish.venueId);
  assert.ok(venue);
  const logoUrl = "https://cdn.hungry.sg/logos/tian-tian-logo.png";
  stubLiveDishReads({
    getDishDetail: async () => dish,
    getStallHeader: async () => ({
      ...venue,
      logoUrl,
    }),
    listStallMenuPage: async () => ({ dishes: [dish] }),
    getVenueOpeningSchedule: async () => undefined,
    getPublicMerchantProfile: async () => undefined,
  });
  const view = await renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
  await view.settle();
  const uris = Array.from(view.container.querySelectorAll('[data-stub="expo-image.Image"]')).map(
    (el) => el.getAttribute("data-uri"),
  );
  assert.ok(
    uris.includes(logoUrl),
    `expected stall card to render StallLogoMark with ${logoUrl}, got ${JSON.stringify(uris)}`,
  );
  await view.unmount();
});
