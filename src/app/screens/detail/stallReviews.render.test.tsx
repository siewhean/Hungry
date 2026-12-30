// Stall page: reviews stay fresh, reachable and free of blocked people; "Open now" follows the clock.
// Run with `node scripts/test-render.mjs <this file>`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach, mock } from "node:test";

import { DishDetailScreenV2 } from "@/app/screens/detail/DishDetailScreenV2";
import { NotFoundScreen } from "@/app/screens/detail/NotFoundScreen";
import { StallDetailScreen } from "@/app/screens/detail/StallDetailScreen";
import { noteReviewWritten } from "@/features/review/reviewWrites";
import {
  clearCommunitySafetySessionState,
  promptReviewSafetyActions,
} from "@/lib/security/communitySafety";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedEntry } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, createFakeNavigation, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { Review } from "@/types/domain";

const STALL = "venue-tian-tian";
const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(async () => {
  await enterScenario("user");
});
afterEach(async () => {
  await cleanup();
  mock.timers.reset();
  clearCommunitySafetySessionState();
  while (restores.length) restores.pop()?.();
});

const entry = (id: string, over: Partial<Review> = {}) =>
  ({
    dishId: `dish-${id}`,
    dishName: `Dish ${id}`,
    review: {
      id,
      authorId: `user-${id}`,
      authorName: `Diner ${id}`,
      rating: 4,
      text: `Review ${id}`,
      createdAt: "2026-10-20T10:00:00.000Z",
      photos: [],
      tags: [],
      wouldRecommend: true,
      ...over,
    },
  }) as unknown as RecentReviewFeedEntry;

const stubPage = (entries: RecentReviewFeedEntry[], hasMore = false) =>
  stub(getHungryService().reviews, "listRecentReviewsPage", async () => ({
    entries,
    hasMore,
    nextCursor: hasMore ? { before: "2026-01-01T00:00:00.000Z", beforeId: "x" } : undefined,
  }));

const openStall = (navigation = createFakeNavigation(), venueId = STALL) =>
  renderScreen(StallDetailScreen as never, {
    name: "StallDetail",
    params: { venueId },
    navigation,
  });

/** A stall the directory knows only by name: no menu. */
const EMPTY_STALL = "venue-no-menu";
function stubEmptyStall() {
  const repo = getDataRepository();
  const venue = repo.getVenueById(STALL);
  assert.ok(venue);
  stub(repo, "getVenueById", () => ({ ...venue, id: EMPTY_STALL }));
  stub(repo, "listDishesByVenue", () => []);
}

test("a review written in the composer shows on the stall page on return", async () => {
  const listeners = new Map<string, Set<() => void>>();
  const navigation = createFakeNavigation();
  navigation.addListener = ((event: string, listener: () => void) => {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set.add(listener));
    return () => set.delete(listener);
  }) as never;
  stubPage([]);
  const view = await openStall(navigation);
  assert.match(view.text(), /No community reviews yet/);
  stubPage([entry("mine")]);
  noteReviewWritten();
  await act(async () => {
    listeners.get("blur")?.forEach((listener) => listener());
    listeners.get("focus")?.forEach((listener) => listener());
  });
  await view.settle();
  assert.match(view.text(), /Review mine/);
});

test("blocking an author drops all their reviews and photos; others stay", async () => {
  const photo = "https://images.hungry.test/blocked.jpg";
  stubPage([
    entry("a1", { authorId: "user-a", photos: [photo] }),
    entry("a2", { authorId: "user-a" }),
    entry("b"),
  ]);
  stub(getHungryService().communitySafety, "blockUser", (async () => undefined) as never);
  const view = await openStall();
  assert.match(view.text(), /Photos from reviews/);
  await act(async () => {
    promptReviewSafetyActions({ reviewId: "a1", authorName: "Diner a", authorId: "user-a" });
    useUIStore.getState().safetyMenu?.onBlock();
  });
  await view.settle();
  assert.doesNotMatch(view.text(), /Review a1|Review a2|Photos from reviews/);
  assert.match(view.text(), /Review b/);
});

test("older reviews stay reachable when none of the first page can be shown", async () => {
  stubPage([], true);
  const view = await openStall();
  assert.ok(view.findByLabel("See more reviews"));
  assert.doesNotMatch(view.text(), /No community reviews yet/);
});

test("a stall with no menu still shows a failed review read, with Retry", async () => {
  stubEmptyStall();
  stub(getHungryService().reviews, "listRecentReviewsPage", async () => {
    throw new Error("offline");
  });
  const view = await openStall(undefined, EMPTY_STALL);
  assert.ok(view.findByTestId("stall-help-fill-card"), "the stall has no menu");
  assert.match(view.text(), /Couldn't load reviews for this stall/);
  stubPage([entry("late")]);
  await view.press(view.findByLabel("Retry"));
  assert.match(view.text(), /Review late/);
});

// 8:59pm in Singapore; the stall closes at 9pm.
const BEFORE_CLOSING = new Date("2026-12-23T12:59:30.000Z");
function stubHours() {
  const repo = getDataRepository();
  const venue = repo.getVenueById(STALL);
  assert.ok(venue);
  stub(repo, "getVenueById", (() => ({
    ...venue,
    isOpen: true,
    closureNotice: undefined,
    openingSchedule: undefined,
    operatingHours: "Daily 10:00 AM - 9:00 PM",
  })) as never);
  stub(getHungryService().discovery, "getVenueOpeningSchedule", async () => undefined);
  stub(getHungryService().discovery, "getPublicMerchantProfile", async () => undefined);
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: BEFORE_CLOSING });
}

test("the stall page stops saying Open now once the stall has closed", async () => {
  stubHours();
  stubPage([]);
  const view = await openStall();
  assert.match(view.text(), /Open now/);
  await act(async () => mock.timers.tick(60_000));
  await view.settle();
  assert.doesNotMatch(view.text(), /Open now/);
  assert.match(view.text(), /Closed now/);
});

const openDish = () => {
  const dish = getDataRepository().listDishesByVenue(STALL)[0];
  return renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId: dish.id, source: "home" },
  });
};

test("the dish page stops saying Open now once the stall has closed", async () => {
  stubHours();
  const view = await openDish();
  assert.match(view.text(), /Open now/);
  await act(async () => mock.timers.tick(60_000));
  await view.settle();
  assert.doesNotMatch(view.text(), /Open now/);
  assert.match(view.text(), /Closed now/);
});

test("a dish page that failed to draw offers Retry and comes back", async () => {
  const broken = { photos: [null] as never, text: { trim: () => "x" } as never };
  const reviews = getHungryService().reviews;
  stub(reviews, "listRecentReviews", async () => [entry("a", broken)]);
  const view = await openDish();
  assert.match(view.text(), /Dish details unavailable/);
  reviews.listRecentReviews = async () => [entry("fine")];
  await view.press(view.findByLabel("Retry"));
  assert.match(view.text(), /Review fine/);
});

test("a tried mark that did not save shows an error, not a success tick", async () => {
  const { setDishTried, profile } = useProfileStore.getState();
  useProfileStore.setState({
    setDishTried: async () => false,
    profile: { ...profile, reviewedDishIds: [] },
  });
  restores.push(() => useProfileStore.setState({ setDishTried, profile }));
  const view = await openDish();
  await view.press(view.findByLabel(/^(Tried it|Mark as tried|I tried it|Tried)/));
  const toast = useUIStore.getState().toast;
  assert.match(toast?.message ?? "", /Couldn't mark this dish as tried/);
  assert.equal(toast?.tone, "error");
});

test("the not-found page scrolls, and its search grows from the middle and stays on screen", async () => {
  const view = await renderScreen(NotFoundScreen as never, { name: "NotFound" });
  const home = view.findByLabel("Back to Home");
  let parent = home?.parentElement ?? null;
  while (parent && window.getComputedStyle(parent).overflowY !== "auto")
    parent = parent.parentElement;
  assert.ok(parent, "the page can scroll to its buttons");
  const input = view.container.querySelector("input");
  let box = input?.parentElement ?? null;
  while (box && window.getComputedStyle(box).position !== "absolute") box = box.parentElement;
  assert.ok(box);
  const right = Number.parseFloat(window.getComputedStyle(box).right);
  assert.ok(right < 0, "the field reaches past the icon on the right as well as the left");
});
