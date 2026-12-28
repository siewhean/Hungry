// "Reviews" of one dish: written reviews only, fresh after the composer, honest about its order.
// Run with `node scripts/test-render.mjs <this file>`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { DishReviewsScreen } from "@/app/screens/detail/DishReviewsScreen";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { noteReviewWritten } from "@/features/review/reviewWrites";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import type { RecentReviewFeedEntry, SortedReviewsOptions } from "@/lib/services/types";
import { cleanup, createFakeNavigation, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DishDetail, Review } from "@/types/domain";

const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

let dish: DishDetail;
beforeEach(async () => {
  await enterScenario("user");
  dish = { ...getDataRepository().listPopularNearby()[0], rating: 4.2, reviewCount: 120 };
  stub(getHungryService().discovery, "getDish", async () => dish);
});
afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
});

const review = (id: string, over: Partial<Review> = {}): Review => ({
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
});

function stubPage(reviews: Review[], hasMore = false) {
  stub(getHungryService().reviews, "listRecentReviewsPage", async () => ({
    entries: reviews.map((entry) => ({ review: entry }) as RecentReviewFeedEntry),
    hasMore,
  }));
  // As a server without the sorting function answers: the newest ones, unsorted.
  stub(getHungryService().reviews, "listSortedReviewsPage", async () => ({
    entries: reviews.map((entry) => ({ review: entry }) as RecentReviewFeedEntry),
    hasMore,
    nextOffset: reviews.length,
    complete: false,
  }));
}

/** A navigation whose focus and blur can be fired, as the stack does when a page is left. */
function focusableNavigation() {
  const listeners = new Map<string, Set<() => void>>();
  const navigation = createFakeNavigation();
  navigation.addListener = ((event: string, listener: () => void) => {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set.add(listener));
    return () => set.delete(listener);
  }) as never;
  const fire = (event: string) => listeners.get(event)?.forEach((listener) => listener());
  return {
    navigation,
    leaveAndReturn: () =>
      act(async () => {
        fire("blur");
        fire("focus");
      }),
  };
}

const open = (navigation = createFakeNavigation()) =>
  renderScreen(DishReviewsScreen as never, {
    name: "DishReviews",
    params: { dishId: dish.id },
    navigation,
  });

test("a review written in the composer shows on return, with the new total", async () => {
  stubPage([]);
  const { navigation, leaveAndReturn } = focusableNavigation();
  const view = await open(navigation);
  assert.match(view.text(), /No written reviews yet/);
  stubPage([review("mine")]);
  dish = { ...dish, reviewCount: 121 };
  noteReviewWritten();
  await leaveAndReturn();
  await view.settle();
  assert.match(view.text(), /Review mine/);
  assert.match(view.text(), /121 ratings/);
});

test("coming back without writing reads nothing again", async () => {
  let reads = 0;
  stub(getHungryService().reviews, "listRecentReviewsPage", async () => {
    reads += 1;
    return { entries: [], hasMore: false };
  });
  const { navigation, leaveAndReturn } = focusableNavigation();
  await open(navigation);
  await leaveAndReturn();
  assert.equal(reads, 1);
});

test("quick star ratings are not counted or listed as written reviews", async () => {
  stubPage([review("words"), review("quick1", { text: "" }), review("quick2", { text: " " })]);
  const view = await open();
  assert.match(view.text(), /120 ratings · 1 written review(?!s)/);
  assert.doesNotMatch(view.text(), /Diner quick/);
});

test("a first page of only quick ratings still offers the older reviews", async () => {
  stubPage([review("quick", { text: "" })], true);
  const view = await open();
  assert.doesNotMatch(view.text(), /No written reviews yet/);
  assert.ok(view.findByLabel("Show more reviews"));
});

test("a sort or photo filter over part of the reviews says how far it reaches", async () => {
  stubPage([review("a"), review("b", { rating: 2 })], true);
  const view = await open();
  const partial = /From the newest 2 reviews\. Show more to add older ones\./;
  assert.doesNotMatch(view.text(), partial, "newest first is right as it is");
  await view.press(view.findByLabel("Sort by most helpful"));
  assert.match(view.text(), partial);
  await view.press(view.findByLabel("Sort by newest"));
  await view.press(view.findByLabel("Only reviews with photos"));
  assert.match(view.text(), partial);
  assert.match(view.text(), /None of these reviews have photos/);
});

test("with every review loaded the sort needs no note", async () => {
  stubPage([review("a"), review("b", { rating: 2 })]);
  const view = await open();
  await view.press(view.findByLabel("Sort by most helpful"));
  assert.doesNotMatch(view.text(), /From the newest/);
});

test("a server that sorts is asked over every review, and its order stands", async () => {
  stubPage([review("a"), review("b")], true);
  const asked: SortedReviewsOptions[] = [];
  stub(getHungryService().reviews, "listSortedReviewsPage", async (options) => {
    asked.push(options);
    return {
      entries: [review("old", { helpfulCount: 9 }), review("a")].map(
        (entry) => ({ review: entry }) as RecentReviewFeedEntry,
      ),
      hasMore: false,
      nextOffset: 2,
      complete: true,
    };
  });
  const view = await open();
  await view.press(view.findByLabel("Sort by most helpful"));
  assert.equal(asked[0].sort, "liked");
  assert.equal(asked[0].dishId, dish.id);
  assert.equal(asked[0].writtenOnly, true);
  assert.match(view.text(), /Review old.*Review a/);
  assert.doesNotMatch(view.text(), /From the newest/);
});

test("from six ratings each star has a bar, and a tap reads only those reviews", async () => {
  stubPage([review("a"), review("b", { rating: 1 })], true);
  stub(getHungryService().reviews, "getDishRatingBars", async () => [1, 0, 0, 90, 29]);
  const asked: (number | undefined)[] = [];
  stub(getHungryService().reviews, "listSortedReviewsPage", async ({ stars }) => {
    asked.push(stars);
    return {
      entries: [{ review: review("b", { rating: 1 }) } as RecentReviewFeedEntry],
      hasMore: false,
      nextOffset: 1,
      complete: true,
    };
  });
  const view = await open();
  assert.ok(view.findByLabel("4 stars, 90 ratings"));
  assert.equal(view.findByLabel("2 stars, 0 ratings")?.getAttribute("aria-disabled"), "true");
  await view.press(view.findByLabel("1 star, 1 rating"));
  assert.deepEqual(asked, [1]);
  assert.ok(!view.findByText("Review a"));
  assert.ok(view.findByText("Review b"));
  await view.press(view.findByLabel("Only 1 star reviews"));
  assert.ok(view.findByText("Review a"), "every review again");
});

test("with a handful of ratings the score stands without bars", async () => {
  stubPage([review("a"), review("b")]);
  stub(getHungryService().reviews, "getDishRatingBars", async () => [0, 0, 0, 2, 0]);
  const view = await open();
  assert.ok(!view.findByTestId("dish-rating-bars"));
});

test("a failed dish read never shows the loaded reviews as the rating total", async () => {
  stub(getHungryService().discovery, "getDish", async () => {
    throw new Error("offline");
  });
  stubPage([review("a"), review("b")], true);
  const view = await open();
  assert.doesNotMatch(view.text(), /2 ratings/);
  assert.match(view.text(), /2\+ written reviews/);
  assert.match(view.text(), /Couldn't load the score for this dish/);
  getHungryService().discovery.getDish = async () => dish;
  await view.press(view.findByLabel("Load the score"));
  assert.match(view.text(), /120 ratings/);
  assert.doesNotMatch(view.text(), /Couldn't load the score/);
});

test("with reviewing off the empty page has no Write a review button", async () => {
  stub(flags, "reviewCreationEnabled", false);
  stubPage([]);
  const view = await open();
  assert.match(view.text(), /No written reviews yet/);
  assert.ok(!view.findByLabel("Write a review"));
});

test("a core-only build shows reviews without Helpful, and keeps report and block", async () => {
  stubPage([review("a")]);
  const normal = await open();
  assert.ok(normal.findByLabel("Helpful"));
  await cleanup();
  stub(flags, "release01CoreOnly", true);
  const view = await open();
  assert.match(view.text(), /Review a/);
  assert.ok(!view.findByLabel("Helpful"));
  assert.ok(view.findByLabel(/^More|report/i), "the report and block menu stays");
});

test("a page that failed to draw offers Retry", async () => {
  // Broken photo data throws while the card draws.
  stubPage([review("a", { photos: [null] as never, text: { trim: () => "x" } as never })]);
  const view = await open();
  assert.match(view.text(), /Reviews unavailable/);
  stubPage([review("fine")]);
  await view.press(view.findByLabel("Retry"));
  assert.match(view.text(), /Review fine/);
});
