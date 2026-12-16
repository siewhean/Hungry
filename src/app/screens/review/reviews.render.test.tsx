// Reviews page group: ReviewDetail menus, the Reviews grid experiment and like ordering.
// Run with `node scripts/test-render.mjs src/app/screens/review/reviews.render.test.tsx`.

import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";
import { Alert } from "react-native";

import { ReviewDetailScreen } from "@/app/screens/review/ReviewDetailScreen";
import { ReviewScreen } from "@/app/screens/review/ReviewScreen";
import { ReviewFeedScreen } from "@/app/screens/review/ReviewFeedScreen";
import { ReviewSuccessModal } from "@/app/screens/review/ReviewSuccessModal";
import {
  OwnReviewActions,
  ReviewPhotoStrip,
  ReviewReaderActions,
  TasteRatingInput,
} from "@/components/review";
import {
  clearDeletedReviewsForSession,
  reviewTileHoldAction,
} from "@/features/review/reviewExplore";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import {
  clearExperimentOverrides,
  resetExperimentSession,
  setExperimentFlagSource,
  setExperimentOverride,
  type ExperimentFlagSource,
} from "@/lib/experiments/experiments";
import {
  getDataRepository,
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type {
  HungryService,
  RecentReviewFeedEntry,
  RecentReviewFeedPage,
} from "@/lib/services/types";
import { rememberReviewFeed } from "@/features/review/reviewFeedCache";
import { useProfileStore } from "@/store/useProfileStore";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { useUIStore } from "@/store/useUIStore";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { cleanup, createFakeNavigation, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(async () => {
  await enterScenario("user");
  clearTrackedAnalyticsEvents();
});
afterEach(async () => {
  await cleanup();
  clearDeletedReviewsForSession();
  Alert.alert = originalAlert;
  setExperimentFlagSource(undefined);
  resetExperimentSession();
  clearExperimentOverrides();
  useReviewDraftStore.getState().resetDraft();
});

const originalAlert = Alert.alert;

/** Answers every Alert by pressing the button named next in `answers`; records the titles. */
/** Answers the action sheet the app shows in place of an alert menu, and waits for it to close. */
async function answerChoice(id: string | null) {
  useChoiceSheetStore.getState().settle(id);
  notifyChoiceSheetClosed();
  await new Promise((resolve) => setTimeout(resolve, 120));
}

function answerAlerts(answers: string[]) {
  const titles: string[] = [];
  Alert.alert = ((
    title: string,
    _message?: string,
    buttons?: { text?: string; onPress?: () => void }[],
  ) => {
    titles.push(title);
    const label = answers.shift();
    buttons?.find((button) => button.text === label)?.onPress?.();
  }) as typeof Alert.alert;
  return titles;
}

/** A fake navigation that can blur and refocus the screen, like leaving and coming back. */
function focusableNavigation() {
  const navigation = createFakeNavigation();
  const listeners = new Map<string, Set<() => void>>();
  let focused = true;
  Object.assign(navigation, {
    isFocused: () => focused,
    addListener: (type: string, listener: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)?.add(listener);
      return () => listeners.get(type)?.delete(listener);
    },
  });
  const emit = (type: "focus" | "blur") => {
    focused = type === "focus";
    for (const listener of [...(listeners.get(type) ?? [])]) listener();
  };
  return { navigation, emit };
}

/** Holds a pressable for longer than the long-press delay (react-native-web responder). */
async function holdDown(view: Awaited<ReturnType<typeof render>>, target: HTMLElement | null) {
  assert.ok(target, "hold target not found");
  const init = { bubbles: true, cancelable: true, button: 0 };
  const PointerCtor = (window as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent;
  target.dispatchEvent(
    PointerCtor ? new PointerCtor("pointerdown", init) : new window.MouseEvent("mousedown", init),
  );
  await new Promise((resolve) => setTimeout(resolve, 600));
  target.dispatchEvent(
    PointerCtor ? new PointerCtor("pointerup", init) : new window.MouseEvent("mouseup", init),
  );
  await view.settle();
}

/** Reads what reportError logs in development, so a test can tell what reached Sentry. */
async function captureReportedErrors(run: () => Promise<void>): Promise<unknown[]> {
  const errors: unknown[] = [];
  const original = console.error;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") errors.push(args[1]);
  };
  try {
    await run();
  } finally {
    console.error = original;
    globals.__DEV__ = previousDev;
  }
  return errors;
}

function entry(
  id: string,
  authorId: string,
  overrides: Partial<RecentReviewFeedEntry["review"]> = {},
) {
  return {
    review: {
      id,
      authorId,
      authorName: authorId === "me" ? "Me" : "Emma",
      rating: 4,
      createdAt: new Date().toISOString(),
      text: "Silky noodles and a deep broth.",
      tags: [],
      wouldRecommend: true,
      photos: ["https://example.com/a.jpg"],
      ...overrides,
    },
    dishId: "dish-laksa",
    dishName: "Katong Laksa",
    venueId: "venue-1",
    venueName: "Laksa Stall",
  } satisfies RecentReviewFeedEntry;
}

/** A live ("supabase" mode) provider whose reviews come from `reviews`. */
function useLiveReviews(reviews: Partial<HungryService["reviews"]>) {
  const base = getServiceProvider();
  const service = { ...base.service, reviews: { ...base.service.reviews, ...reviews } };
  setServiceProvider({ ...base, mode: "supabase", service });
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

// ─── ReviewDetail ────────────────────────────────────────────────────────────

test("ReviewDetail: someone else's review has a Report / Block menu and a like (REV-1, REV-2)", async () => {
  useLiveReviews({ getReviewById: async () => entry("r-other", "user-emma") });
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "r-other" },
  });
  const menu = view.findByLabel("More options");
  assert.ok(menu, "header menu is shown");
  assert.ok(view.findByLabel(/^Helpful/), "the Helpful vote is shown");
  assert.ok(view.findByLabel("Rated 4 out of 5"), "compact read-only stars (REV-14)");
  await view.press(menu);
  assert.equal(
    (await import("@/store/useUIStore")).useUIStore.getState().safetyMenu?.label,
    "review",
  );
});

test("ReviewDetail: your own review has Manage, not Report, and no like (REV-2)", async () => {
  const me = useProfileStore.getState().profile.id;
  useLiveReviews({ getReviewById: async () => entry("r-own", me) });
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "r-own" },
  });
  assert.ok(view.findByLabel("Manage your review"));
  assert.equal(view.findByLabel("More options"), null);
  assert.equal(view.findByLabel(/^Helpful/), null);
});

test("ReviewDetail: a missing review says so without blaming its author (REV-X4)", async () => {
  useLiveReviews({ getReviewById: async () => null });
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "gone" },
  });
  assert.match(view.text(), /removed, or the link is wrong/);
  assert.doesNotMatch(view.text(), /removed by its author/);
});

test("ReviewDetail: the dish is named once, Share is in the header and View dish is the main button (RA-3, RA-4)", async () => {
  useLiveReviews({ getReviewById: async () => entry("r-other", "user-emma") });
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "r-other" },
  });
  const text = view.text();
  assert.equal(text.split("Katong Laksa").length - 1, 1, "the dish name appears once");
  assert.ok(view.findByLabel("Open Laksa Stall"), "the stall is one link line");
  assert.ok(view.findByLabel("Share this review"), "Share is an icon button in the header");
  assert.equal(view.findByText("Share this review"), null, "no stacked Share button");
  assert.ok(view.findByText("View dish"));
  assert.ok(view.findByText("I had this too"));
  assert.equal(view.findByText("See Katong Laksa"), null);
});

// ─── Reviews grid: review_tile_labels_v1 ─────────────────────────────────────

test("Reviews grid, control: photo and date only, and opening a tile sends review_opened", async () => {
  const flags = fakeFlags({ review_tile_labels_v1: "control" });
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [entry("r1", "user-emma")], hasMore: false }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  assert.ok(view.findByTestId("review-tile-r1"));
  assert.equal(view.findByTestId("review-tile-labels"), null);
  assert.doesNotMatch(view.findByTestId("review-tile-r1")?.textContent ?? "", /Katong Laksa/);
  assert.deepEqual(flags.exposures, ["review_tile_labels_v1"]);

  await view.press(view.findByTestId("review-tile-r1"));
  const opened = getTrackedAnalyticsEvents().find((event) => event.event === "review_opened");
  assert.equal(opened?.properties?.review_id, "r1");
  assert.equal(opened?.properties?.source, "grid");
});

test("Reviews grid: the page this account saw last shows before the server answers, then is replaced", async () => {
  fakeFlags({ review_tile_labels_v1: "control" });
  const me = useProfileStore.getState().profile.id;
  rememberReviewFeed(me, { entries: [entry("old", "user-emma")], hasMore: false });
  let answer: (page: RecentReviewFeedPage) => void = () => undefined;
  useLiveReviews({
    listRecentReviewsPage: () =>
      new Promise<RecentReviewFeedPage>((resolve) => {
        answer = resolve;
      }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Review" });
  assert.ok(view.findByTestId("review-tile-old"), "the remembered review is on screen at once");

  await act(async () => answer({ entries: [entry("new", "user-emma")], hasMore: false }));
  await view.settle();
  assert.ok(view.findByTestId("review-tile-new"), "the server's page replaces it");
  assert.equal(view.findByTestId("review-tile-old"), null);
});

test("Reviews grid: a failed refresh keeps the remembered page instead of an error", async () => {
  fakeFlags({ review_tile_labels_v1: "control" });
  const me = useProfileStore.getState().profile.id;
  rememberReviewFeed(me, { entries: [entry("old", "user-emma")], hasMore: false });
  useLiveReviews({
    listRecentReviewsPage: async () => {
      throw new Error("offline");
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Review" });
  await view.settle();
  assert.ok(view.findByTestId("review-tile-old"));
});

test("Reviews grid, labels: the dish name and stars sit on the tile", async () => {
  fakeFlags({ review_tile_labels_v1: "labels" });
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [entry("r1", "user-emma")], hasMore: false }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  assert.ok(view.findByTestId("review-tile-labels"));
  assert.match(view.findByTestId("review-tile-r1")?.textContent ?? "", /Katong Laksa/);
});

test("Reviews grid: an empty live grid and mock mode never expose the experiment", async () => {
  const flags = fakeFlags({ review_tile_labels_v1: "labels" });
  useLiveReviews({ listRecentReviewsPage: async () => ({ entries: [], hasMore: false }) });
  await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await cleanup();
  await enterScenario("user");
  await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  assert.deepEqual(flags.exposures, []);
});

test("Reviews first paint requests 18 reviews including text-only entries", async () => {
  const seen: unknown[] = [];
  useLiveReviews({
    listRecentReviewsPage: async (options) => {
      seen.push({ limit: options?.limit, withPhotos: options?.withPhotos });
      return { entries: [entry("r1", "user-emma")], hasMore: false };
    },
  });
  await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  assert.deepEqual(seen, [{ limit: 18, withPhotos: undefined }]);
});

test("Reviews grid: a review without a photo is a text tile with the dish, stars and words", async () => {
  useLiveReviews({
    listRecentReviewsPage: async () => ({
      entries: [entry("r-text", "user-emma", { photos: [] }), entry("r-photo", "user-emma")],
      hasMore: false,
    }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  const textTile = view.findByTestId("review-tile-r-text");
  assert.ok(textTile, "the text-only review is on the grid");
  assert.ok(textTile.querySelector("[data-testid='review-text-tile']"), "drawn as a text tile");
  assert.match(textTile.textContent ?? "", /Katong Laksa/);
  assert.match(textTile.textContent ?? "", /Silky noodles/);
  const photoTile = view.findByTestId("review-tile-r-photo");
  assert.ok(photoTile);
  assert.equal(photoTile.querySelector("[data-testid='review-text-tile']"), null);
});

test("Reviews grid: your own moderated review is left out of the public grid (REV-X5)", async () => {
  const me = useProfileStore.getState().profile.id;
  useLiveReviews({
    listRecentReviewsPage: async () => ({
      entries: [entry("mine", me, { moderationState: "hidden" }), entry("r1", "user-emma")],
      hasMore: false,
    }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  assert.equal(view.findByTestId("review-tile-mine"), null);
  assert.ok(view.findByTestId("review-tile-r1"));
});

// ─── Likes ───────────────────────────────────────────────────────────────────

test("like, unlike, like quickly: one request in flight, the final state wins (REV-10)", async () => {
  const sent: boolean[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reviews = getHungryService().reviews;
  const original = reviews.setReviewHelpful;
  reviews.setReviewHelpful = async (_id, helpful) => {
    sent.push(helpful);
    if (sent.length === 1) await gate;
  };
  try {
    const view = await render(
      createElement(ReviewReaderActions, {
        review: { id: "r-like", authorId: "user-emma", authorName: "Emma", helpfulCount: 0 },
        isOwn: false,
        returnRoute: { name: "ReviewDetail", params: { reviewId: "r-like" } },
        onRemoved: () => undefined,
      }),
    );
    const like = () => view.findByLabel(/^Helpful/);
    await view.press(like());
    await view.press(like());
    await view.press(like());
    assert.deepEqual(sent, [true], "later taps wait for the request in flight");
    release();
    await view.settle();
    assert.deepEqual(sent, [true]);
    assert.equal(like()?.getAttribute("aria-label"), "Helpful, 1 person found this helpful");
    assert.equal(
      getTrackedAnalyticsEvents().filter((event) => event.event === "review_helpful_toggled")
        .length,
      3,
    );
  } finally {
    reviews.setReviewHelpful = original;
  }
});

// ─── Round-three post-verify (REV-V1..V5, REV-19) ────────────────────────────

test("ReviewDetail refetches on refocus without a skeleton and takes the new like count (REV-2, REV-V3)", async () => {
  let reads = 0;
  useLiveReviews({
    getReviewById: async () => {
      reads += 1;
      return entry("r-other", "user-emma", { helpfulCount: reads === 1 ? 1 : 5 });
    },
  });
  const { navigation, emit } = focusableNavigation();
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "r-other" },
    navigation,
  });
  assert.equal(reads, 1);
  assert.ok(view.findByLabel("Helpful, 1 person found this helpful"));
  emit("blur");
  emit("focus");
  await view.settle();
  assert.equal(reads, 2, "coming back reads the review again");
  assert.equal(view.findByLabel("Loading review"), null, "no skeleton on a refocus");
  assert.ok(
    view.findByLabel("Helpful, 5 people found this helpful"),
    "the vote shows the refetched count",
  );
});

test("the success modal's View review opens the posted review (REV-2)", async () => {
  useLiveReviews({});
  const opened: string[] = [];
  useUIStore.getState().showReviewSuccess({
    reviewId: "r-new",
    dishName: "Katong Laksa",
    venueName: "Laksa Stall",
    xpEarned: 10,
  });
  const view = await render(
    createElement(ReviewSuccessModal, {
      onOpenHistory: () => undefined,
      onOpenReview: (id: string) => opened.push(id),
    }),
  );
  await view.press(view.findByText("View review"));
  assert.deepEqual(opened, ["r-new"]);
  assert.equal(useUIStore.getState().reviewSuccess, null);
});

test("a review deleted on ReviewDetail leaves the Reviews grid on its next focus (REV-V1)", async () => {
  const me = useProfileStore.getState().profile.id;
  const deleted: string[] = [];
  useLiveReviews({
    getReviewById: async () => entry("mine", me),
    listRecentReviewsPage: async () => ({
      entries: [entry("mine", me), entry("r1", "user-emma")],
      hasMore: false,
    }),
    deleteReview: async (id: string) => {
      deleted.push(id);
    },
  });
  const grid = focusableNavigation();
  const gridView = await renderScreen(ReviewFeedScreen as never, {
    name: "Reviews",
    navigation: grid.navigation,
  });
  assert.ok(gridView.findByTestId("review-tile-mine"));
  grid.emit("blur");

  const detail = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "mine" },
  });
  answerAlerts(["Delete"]);
  await detail.press(detail.findByLabel("Manage your review"));
  assert.equal(useChoiceSheetStore.getState().request?.title, "Your review");
  await answerChoice("delete");
  await detail.settle();
  assert.deepEqual(deleted, ["mine"]);

  grid.emit("focus");
  await gridView.settle();
  assert.equal(gridView.findByTestId("review-tile-mine"), null, "the deleted tile is gone");
  assert.ok(gridView.findByTestId("review-tile-r1"));
});

test("holding your own tile opens Edit / Delete, not Report (REV-4a)", async () => {
  const me = useProfileStore.getState().profile.id;
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [entry("mine", me)], hasMore: false }),
  });
  const titles = answerAlerts([]);
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await holdDown(view, view.findByTestId("review-tile-mine"));
  // An action sheet, not an alert (HIG, Action sheets).
  assert.deepEqual(titles, []);
  assert.deepEqual(
    useChoiceSheetStore.getState().request?.options.map((option) => option.label),
    ["Edit review", "Delete review"],
  );
  assert.equal(useUIStore.getState().safetyMenu, null, "no report menu for your own review");
  await answerChoice(null);
});

test("holding your own tile does nothing when editing is unavailable (REV-V2)", async () => {
  assert.equal(reviewTileHoldAction({ isOwn: true, canEditOwnReviews: false }), null);
  assert.equal(reviewTileHoldAction({ isOwn: true, canEditOwnReviews: true }), "manage");
  assert.equal(reviewTileHoldAction({ isOwn: false, canEditOwnReviews: false }), "report");
  const me = useProfileStore.getState().profile.id;
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [entry("mine", me)], hasMore: false }),
    updateReview: undefined,
    deleteReview: undefined,
  });
  const titles = answerAlerts([]);
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await holdDown(view, view.findByTestId("review-tile-mine"));
  assert.deepEqual(titles, []);
  assert.equal(useChoiceSheetStore.getState().request, null);
  assert.equal(useUIStore.getState().safetyMenu, null);
});

test("For your taste with no match shows its own empty state and Show all reviews (REV-9)", async () => {
  // The review's dish is not in the catalog, so it can never match the diner's palette.
  useLiveReviews({
    listRecentReviewsPage: async () => ({
      entries: [{ ...entry("r1", "user-emma"), dishId: "dish-not-in-catalog" }],
      hasMore: false,
    }),
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  const tasteChip = view.findByLabel("Show reviews for your taste");
  assert.ok(tasteChip, "the diner has a palette, so the For you tab shows");
  await view.press(tasteChip);
  assert.match(view.text(), /No reviews for your taste yet/);
  assert.equal(view.findByTestId("review-tile-r1"), null);
  await view.press(view.findByText("Show all reviews"));
  assert.ok(view.findByTestId("review-tile-r1"));
});

test("the empty Reviews page invites the first review with the floating Post icon (RA-2)", async () => {
  useLiveReviews({ listRecentReviewsPage: async () => ({ entries: [], hasMore: false }) });
  const navigation = createFakeNavigation();
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews", navigation });
  assert.match(view.text(), /Be the first to review a dish/);
  assert.equal(view.findByText("Add a dish"), null);
  await view.press(view.findByLabel("Post a review"));
  assert.equal(reviewEvents("review_empty_state_cta_pressed").length, 1);
  assert.deepEqual(navigation.calls.at(-1), {
    method: "navigate",
    args: ["ReviewStack", { screen: "ReviewMain" }],
  });
});

test("the Reviews Post button is larger and clears the native tab bar", async () => {
  useLiveReviews({ listRecentReviewsPage: async () => ({ entries: [], hasMore: false }) });
  const view = await render(
    createElement<{ isTab?: boolean; nativeTab?: boolean }>(ReviewFeedScreen, {
      isTab: true,
      nativeTab: true,
    }),
  );
  const post = view.findByLabel("Post a review");
  assert.ok(post);
  const style = window.getComputedStyle(post);
  assert.equal(style.width, "56px");
  assert.equal(style.height, "56px");
  assert.ok(parseFloat(style.bottom) > 62, "clears the native tab height");
});

test("each taste is one labelled radio group with five radios (REV-16)", async () => {
  const view = await render(
    createElement(TasteRatingInput, { values: { spicy: 2 }, onChange: () => undefined }),
  );
  const groups = Array.from(document.body.querySelectorAll('[role="radiogroup"]'));
  assert.ok(groups.length >= 5);
  for (const group of groups) {
    assert.ok(group.getAttribute("aria-label"), "each group is named after its taste");
    assert.equal(group.querySelectorAll('[role="radio"]').length, 5);
  }
  assert.ok(view.findByLabel("Spicy"));
});

test("an expected edit refusal stays out of Sentry; a real failure on a dish page reports (REV-V5)", async () => {
  const reviews = getHungryService().reviews;
  const original = reviews.updateReview;
  let failure: unknown = { code: "23514", message: "Please keep reviews friendly" };
  reviews.updateReview = async () => {
    throw failure;
  };
  try {
    const errors = await captureReportedErrors(async () => {
      const view = await render(
        createElement(OwnReviewActions, {
          review: { id: "r-own", rating: 4, text: "Good" },
          onUpdated: () => undefined,
          onDeleted: () => undefined,
        }),
      );
      await view.press(view.findByLabel("Edit your review"));
      await view.press(view.findByText("Save"));
      failure = new Error("connection reset by peer");
      await view.press(view.findByText("Save"));
    });
    assert.deepEqual(
      errors.map((error) => (error as Error).message),
      ["connection reset by peer"],
    );
  } finally {
    reviews.updateReview = original;
  }
});

test("tapping a review photo opens it full screen (REV-19)", async () => {
  const view = await render(
    createElement(ReviewPhotoStrip, {
      photos: ["https://example.com/a.jpg", "https://example.com/b.jpg"],
      subject: "Katong Laksa, review by Emma",
    }),
  );
  assert.equal(view.findByLabel("Close photos"), null);
  await view.press(view.findByLabel("Photo 2 of 2, Katong Laksa, review by Emma"));
  assert.ok(view.findByLabel("Close photos"), "the full-screen viewer is open");
});

test("the review page has no subtitle line under its title", async () => {
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  assert.ok(view.findByText("Post"));
  assert.doesNotMatch(view.text(), /Share what you ate/);
});

test("the dish picker search fills the row beside the close chevron instead of collapsing", async () => {
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  const search = view.findByLabel("Search dishes or stalls");
  assert.ok(search, "the picker's search field is on screen");
  // Input's own wrapper sizes to its content, so the field only fills the row when something
  // around it takes the free width (flex: 1) and can shrink (min-width: 0).
  const slot = search.parentElement?.parentElement?.parentElement;
  assert.match(slot?.getAttribute("style") ?? "", /flex: 1 1 0%/);
  assert.match(slot?.getAttribute("style") ?? "", /min-width: 0px/);
  // The picker leaves with one chevron, not a "Close" word.
  assert.ok(view.findByLabel("Close"), "the chevron closes the picker");
  assert.equal(view.findByText("Close"), null, "no Close text button");
});

test("Suggest a dish in the picker opens the suggestion form for that stall, not the stall page", async () => {
  const { first } = twoDishes();
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  const venue = getDataRepository().getVenueById(first.venueId);
  await view.type(view.findByLabel("Search dishes or stalls"), venue?.name ?? "");
  await view.press(view.findByLabel(`Choose a dish at ${venue?.name}`));
  await view.settle();
  assert.ok(view.findByLabel("Back"), "inside a stall the chevron goes back to the stall list");
  assert.equal(view.findByText("Back"), null, "no Back text button");
  await view.press(view.findByText("Don't see it? Suggest a dish"));
  await view.settle();
  const call = view.navigation.calls.find(
    (entry) => entry.method === "navigate" && entry.args[0] === "SuggestDish",
  );
  assert.ok(call, "the SuggestDish form opens");
  assert.deepEqual(call.args[1], { venueId: first.venueId, subjectName: venue?.name });
});

// ─── Editor and dish picker (REV-5, REV-10, REV-11, REV-13, REV-14, REV-21) ──

/** Two dishes at two different stalls of the mock catalog. */
function twoDishes() {
  const repository = getDataRepository();
  const dishes = repository
    .listBuildings()
    .flatMap((building) => repository.listVenuesByBuilding(building.id))
    .flatMap((venue) => repository.listDishesByVenue(venue.id));
  const first = dishes[0];
  const second = dishes.find((dish) => dish.venueId !== first.venueId) ?? dishes[1];
  return { first, second };
}

function reviewEvents(name: string) {
  return getTrackedAnalyticsEvents().filter((event) => event.event === name);
}

test("switching dish with only tags set asks first, and review_started is sent once per draft (REV-13)", async () => {
  const { first, second } = twoDishes();
  const draft = useReviewDraftStore.getState();
  draft.selectDish(first.venueId, first.id);
  draft.toggleTag("Spicy");
  const titles = answerAlerts(["Keep current dish", "Change dish"]);
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.press(view.findByLabel("Change dish"));
  await view.settle();
  await view.type(view.findByLabel("Search dishes or stalls"), second.name);
  await view.press(view.findByLabel(`Review ${second.name} at ${second.venueName}`));
  assert.deepEqual(titles, ["Change dish?"], "tags alone count as something to lose");
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, first.id);

  await view.press(view.findByLabel(`Review ${second.name} at ${second.venueName}`));
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, second.id);
  assert.equal(reviewEvents("review_started").length, 1, "one attempt, however many dishes");
});

test("the dish picker says which building a stall is in (REV-10)", async () => {
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  const { first } = twoDishes();
  await view.type(view.findByLabel("Search dishes or stalls"), first.name);
  const building = getDataRepository()
    .listBuildings()
    .find((row) => row.id === first.buildingId)!;
  assert.match(view.text(), new RegExp(building.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("the dish picker searches the server once typing pauses and shows its building (REV-11)", async () => {
  const base = getServiceProvider();
  const calls: string[] = [];
  const discovery = {
    ...base.service.discovery,
    searchVenuesByLocation: async (request: { query?: string }) => {
      calls.push(`venues:${request.query}`);
      return [
        {
          id: "srv-venue",
          buildingId: "srv-building",
          buildingName: "Faraway Food Centre",
          name: "Server Only Stall",
          unitNumber: "#01-01",
          floor: "1",
          isOpen: true,
          topDishId: "",
          operatingHours: "",
          deliveryLinks: [],
        },
      ];
    },
    searchDishes: async () => {
      calls.push("dishes");
      return [];
    },
  };
  setServiceProvider({ ...base, service: { ...base.service, discovery } });

  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.settle();
  const field = view.findByLabel("Search dishes or stalls");
  await view.type(field, "ser");
  await view.type(field, "serv");
  assert.deepEqual(calls, [], "nothing is sent while typing");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await view.settle();
  assert.deepEqual(calls, ["venues:serv", "dishes"], "one request for the paused query");
  assert.ok(view.findByText("Server Only Stall"));
  assert.ok(view.findByText("Faraway Food Centre · #01-01"));
});

test("a failed picker search falls back to the cached catalog and is reported (REV-11)", async () => {
  const { first } = twoDishes();
  const base = getServiceProvider();
  const discovery = {
    ...base.service.discovery,
    searchVenuesByLocation: async () => {
      throw new Error("search offline");
    },
  };
  setServiceProvider({ ...base, service: { ...base.service, discovery } });
  const errors = await captureReportedErrors(async () => {
    const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
    await view.settle();
    await view.type(view.findByLabel("Search dishes or stalls"), first.name);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await view.settle();
    assert.ok(view.findByLabel(new RegExp(`^Review ${first.name} at `)), "cached dish row shown");
  });
  assert.deepEqual(
    errors.map((error) => (error as Error).message),
    ["search offline"],
  );
});

test("the editor opens in quick-log mode and expands to a full review (RA-1)", async () => {
  const { first } = twoDishes();
  useReviewDraftStore.getState().selectDish(first.venueId, first.id);
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  assert.ok(view.findByLabel("Cancel"), "Cancel sits in the header");
  const quickLog = view.findByText("I ate this")?.closest("[role=button], button");
  assert.ok(quickLog, "quick log is available in the header");
  assert.notEqual(quickLog.getAttribute("aria-disabled"), "true");
  assert.equal(view.findByText("Photo (optional)"), null);
  await view.press(view.findByText("Add words or a photo"));
  assert.ok(view.findByText("Publish"));
  assert.ok(view.findByText("Photo (optional)"));
  assert.equal(view.findByText("Taste tags"), null, "tags are folded away");
  await view.press(view.findByLabel("Add more detail (optional)"));
  assert.ok(view.findByText("Taste tags"));
  assert.ok(view.findByText("Would you recommend it?"));
});

test("the editor reports the compact variant on every field event (RA-1)", async () => {
  const { first } = twoDishes();
  useReviewDraftStore.getState().selectDish(first.venueId, first.id);
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  useReviewDraftStore.getState().setRating(4);
  await view.settle();
  const variants = reviewEvents("review_editor_field_completed").map(
    (event) => event.properties?.variant,
  );
  assert.ok(variants.length > 0);
  assert.ok(variants.every((variant) => variant === "compact"));
});

test("a dish with no photo shows a tile, not a blank gap, in the editor's dish card (RA-5)", async () => {
  const { first } = twoDishes();
  const repository = getDataRepository();
  const dish = repository.getDishById(first.id);
  assert.ok(dish);
  const original = dish.imageUrl;
  dish.imageUrl = "";
  try {
    useReviewDraftStore.getState().selectDish(first.venueId, first.id);
    const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
    assert.equal(view.findByLabel(`${first.name} photo`), null);
    assert.ok(view.findByLabel("Change dish"));
  } finally {
    dish.imageUrl = original;
  }
});

test("review_editor_field_completed fires once per field (REV-21)", async () => {
  const { first } = twoDishes();
  useReviewDraftStore.getState().selectDish(first.venueId, first.id);
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  const store = useReviewDraftStore.getState();
  store.setRating(4);
  await view.settle();
  store.setRating(5);
  store.setText("Great");
  store.setText("Great broth");
  await view.settle();
  const fields = reviewEvents("review_editor_field_completed").map(
    (event) => event.properties?.field,
  );
  assert.deepEqual([...fields].sort(), ["dish", "rating", "text"]);
});

test("review_feed_viewed fires once per focus, not for a preloaded tab (REV-21)", async () => {
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [entry("r1", "user-emma")], hasMore: false }),
  });
  const { navigation, emit } = focusableNavigation();
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews", navigation });
  assert.equal(reviewEvents("review_feed_viewed").length, 1);
  emit("blur");
  await view.settle();
  assert.equal(reviewEvents("review_feed_viewed").length, 1, "leaving is not a view");
  emit("focus");
  await view.settle();
  assert.equal(reviewEvents("review_feed_viewed").length, 2);
});

test("search distinguishes pending and failed requests from no matches, and retries the same query", async () => {
  const queries: string[] = [];
  let fail!: () => void;
  useLiveReviews({
    listRecentReviewsPage: async () => ({ entries: [], hasMore: false }),
    searchReviewsPage: async ({ query }) => {
      queries.push(query);
      if (queries.length === 1)
        return new Promise<never>((_, reject) => {
          fail = () => reject(new Error("offline"));
        });
      return { entries: [], hasMore: false };
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Review" });
  await view.press(view.findByLabel("Search reviews"));
  await view.type(view.container.querySelector("input"), "soup");
  assert.ok(view.findByText("Searching reviews…"));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350));
  });
  assert.equal(view.findByText("No reviews found"), null);
  assert.equal(view.findByText("0 results"), null);
  await captureReportedErrors(async () => {
    await act(async () => fail());
  });
  assert.ok(view.findByText("Couldn't search reviews"));
  assert.equal(view.findByText("No reviews found"), null);
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.deepEqual(queries, ["soup", "soup"]);
  assert.ok(view.findByText("No reviews found"));
});

test("a warm page from launch fills the grid at once, and first focus only tops it up when stale", async () => {
  const { clearReviewFeedWarmCache, setCachedReviewFeedPage } =
    await import("@/features/review/warmReviewFeed");
  const calls: unknown[] = [];
  useLiveReviews({
    listRecentReviewsPage: async (options) => {
      calls.push(options);
      return { entries: [], hasMore: false };
    },
  });
  setCachedReviewFeedPage({ entries: [entry("r-warm", "user-emma")], hasMore: false }, undefined, {
    persist: false,
  });
  try {
    const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
    assert.ok(view.findByTestId("review-tile-r-warm"), "the warm review shows with no skeleton");
    assert.deepEqual(calls, [], "a fresh warm page is not read again on first focus");
  } finally {
    clearReviewFeedWarmCache();
  }
});

test("a failed top-up with nothing on screen is an error with Try again, not an endless skeleton", async () => {
  const { clearReviewFeedWarmCache, setCachedReviewFeedPage } =
    await import("@/features/review/warmReviewFeed");
  let fail = true;
  useLiveReviews({
    listRecentReviewsPage: async () => {
      if (fail) throw new Error("offline");
      return { entries: [entry("r-back", "user-emma")], hasMore: false };
    },
  });
  // An empty warm page from long ago: first focus asks only for newer reviews ("prepend").
  setCachedReviewFeedPage({ entries: [], hasMore: false }, undefined, {
    fetchedAt: Date.now() - 24 * 60 * 60 * 1000,
    persist: false,
  });
  try {
    let view!: Awaited<ReturnType<typeof renderScreen>>;
    await captureReportedErrors(async () => {
      view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
      await view.settle();
    });
    assert.ok(view.findByText("Couldn't load reviews"));
    fail = false;
    await view.press(view.findByText("Try again"));
    await view.settle();
    assert.ok(view.findByTestId("review-tile-r-back"));
  } finally {
    clearReviewFeedWarmCache();
  }
});
