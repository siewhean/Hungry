// Reviews: searching, refreshing, resuming a draft, Only me after a Post that seemed to fail,
// menus that can't load, broken photos and shares that never opened. Run with
// `node scripts/test-render.mjs src/app/screens/review/reviewFixes.render.test.tsx`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { act, createElement, createRef } from "react";
import test, { afterEach, beforeEach } from "node:test";
import { Alert, Linking } from "react-native";

import { ReviewDetailScreen } from "@/app/screens/review/ReviewDetailScreen";
import { ReviewFeedScreen } from "@/app/screens/review/ReviewFeedScreen";
import { ReviewScreen } from "@/app/screens/review/ReviewScreen";
import { ReviewShareSheet } from "@/app/screens/review/ReviewShareSheet";
import { shareLink } from "@/features/share/messagingShare";
import { clearTrackedAnalyticsEvents, getTrackedAnalyticsEvents } from "@/lib/analytics";
import {
  getDataRepository,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type {
  HungryService,
  RecentReviewFeedEntry,
  RecentReviewFeedPage,
  SubmitReviewInput,
} from "@/lib/services/types";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useReviewDraftStore } from "@/store/useReviewDraftStore";
import { useUIStore } from "@/store/useUIStore";
import {
  cleanup,
  createFakeNavigation,
  render,
  renderScreen,
  type RenderResult,
} from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const baseProvider = getServiceProvider();
const originalAlert = Alert.alert;
const originalOpenUrl = Linking.openURL;
const originalConsoleError = console.error;

beforeEach(async () => {
  await enterScenario("user");
  useReviewDraftStore.getState().resetDraft();
  clearTrackedAnalyticsEvents();
  // reportError and a failed write print in tests that make a call fail on purpose.
  console.error = () => undefined;
});
afterEach(async () => {
  await cleanup();
  console.error = originalConsoleError;
  Alert.alert = originalAlert;
  Linking.openURL = originalOpenUrl;
  setServiceProvider(baseProvider);
  useReviewDraftStore.getState().resetDraft();
});

const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

function entry(
  id: string,
  overrides: Partial<RecentReviewFeedEntry["review"]> = {},
): RecentReviewFeedEntry {
  return {
    review: {
      id,
      authorId: "user-emma",
      authorName: "Emma",
      rating: 4,
      createdAt: new Date().toISOString(),
      text: "Silky noodles.",
      tags: [],
      wouldRecommend: true,
      photos: [],
      ...overrides,
    },
    dishId: "dish-laksa",
    dishName: "Katong Laksa",
    venueId: "venue-1",
    venueName: "Laksa Stall",
  };
}

function serveWith(
  overrides: { [K in "reviews" | "discovery"]?: Partial<HungryService[K]> },
  mode: "mock" | "supabase" = "supabase",
) {
  const base = getServiceProvider();
  setServiceProvider({
    ...base,
    mode,
    service: {
      ...base.service,
      reviews: { ...base.service.reviews, ...overrides.reviews },
      discovery: { ...base.service.discovery, ...overrides.discovery },
    },
  });
}

type Fiber = { memoizedProps?: Record<string, unknown>; return?: Fiber | null };
/** The nearest prop named `name` around `node` (jsdom never scrolls or pulls a list). */
function propAround(node: Element | null, name: string): unknown {
  assert.ok(node);
  const key = Object.keys(node).find((entryKey) => entryKey.startsWith("__reactFiber$"));
  let fiber = key ? (node as unknown as Record<string, Fiber | null>)[key] : null;
  while (fiber && fiber.memoizedProps?.[name] === undefined) fiber = fiber.return ?? null;
  assert.ok(fiber, `${name} is set around the element`);
  return fiber.memoizedProps?.[name];
}
async function pullDown(view: RenderResult, node: Element | null) {
  const control = propAround(node, "refreshControl") as { props: { onRefresh: () => void } };
  await act(async () => control.props.onRefresh());
  await view.settle();
}
const reachEnd = (node: Element | null) =>
  act(async () => (propAround(node, "onEndReached") as () => void)());

async function searchFor(view: RenderResult, query: string) {
  await view.press(view.findByLabel("Search reviews"));
  await view.type(
    document.body.querySelector("input[placeholder='Search reviews']") as HTMLInputElement,
    query,
  );
  await wait(400);
  await view.settle();
}

// ─── The Reviews list ────────────────────────────────────────────────────────

test("review search asks for reviews without a photo too, on every page", async () => {
  const seen: (boolean | undefined)[] = [];
  serveWith({
    reviews: {
      listRecentReviewsPage: async () => ({ entries: [entry("r1")], hasMore: false }),
      searchReviewsPage: async ({ withPhotos, before }) => {
        seen.push(withPhotos);
        return before
          ? { entries: [entry("s2")], hasMore: false }
          : { entries: [entry("s1")], hasMore: true, nextCursor: { before: "t", beforeId: "s1" } };
      },
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await searchFor(view, "laksa");
  await reachEnd(view.findByTestId("review-tile-s1"));
  await view.settle();
  assert.ok(view.findByTestId("review-tile-s2"));
  assert.deepEqual(seen, [false, false]);
});

test("a failed review search says so above the matches it still shows, and pulling down searches again", async () => {
  let offline = true;
  let feedLoads = 0;
  serveWith({
    reviews: {
      listRecentReviewsPage: async () => {
        feedLoads += 1;
        return { entries: [entry("r1")], hasMore: false };
      },
      searchReviewsPage: async () => {
        if (offline) throw new Error("offline");
        return { entries: [entry("s1"), entry("s2")], hasMore: false };
      },
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await searchFor(view, "laksa");
  assert.ok(view.findByTestId("review-tile-r1"), "the loaded match stays");
  assert.match(view.text(), /Couldn't search every review\. 1 found in the latest ones/);

  offline = false;
  const loadsBefore = feedLoads;
  await pullDown(view, view.findByTestId("review-tile-r1"));
  assert.ok(view.findByTestId("review-tile-s2"));
  assert.match(view.text(), /2 results/);
  assert.doesNotMatch(view.text(), /Couldn't search every review/);
  assert.equal(feedLoads, loadsBefore, "the search is refreshed, not the list behind it");

  // A refresh that fails keeps the results on screen.
  offline = true;
  await pullDown(view, view.findByTestId("review-tile-s1"));
  assert.ok(view.findByTestId("review-tile-s2"));
  assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't refresh reviews/);
});

test("newer reviews on their way are kept when the list end asks for older ones", async () => {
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
  let answerNewer: (page: RecentReviewFeedPage) => void = () => undefined;
  serveWith({
    reviews: {
      listRecentReviewsPage: (options) => {
        if (options?.after) {
          return new Promise<RecentReviewFeedPage>((resolve) => {
            answerNewer = resolve;
          });
        }
        return Promise.resolve(
          options?.before
            ? { entries: [entry("older")], hasMore: false }
            : {
                entries: [entry("known")],
                hasMore: true,
                nextCursor: { before: "t", beforeId: "known" },
              },
        );
      },
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews", navigation });
  const emit = (type: "focus" | "blur") =>
    act(async () => {
      focused = type === "focus";
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    });
  await emit("blur");
  const realNow = Date.now;
  Date.now = () => realNow() + 60_000;
  try {
    await emit("focus");
  } finally {
    Date.now = realNow;
  }
  await reachEnd(view.findByTestId("review-tile-known"));
  await act(async () => answerNewer({ entries: [entry("newer")], hasMore: false }));
  await view.settle();
  for (const id of ["newer", "known", "older"]) {
    assert.ok(view.findByTestId(`review-tile-${id}`), `${id} is on the list`);
  }
});

test("editing your review in the search results changes the card on screen", async () => {
  const me = useProfileStore.getState().profile.id;
  const own = entry("mine", { authorId: me, authorName: "Me", text: "Old words" });
  serveWith({
    reviews: {
      listRecentReviewsPage: async () => ({ entries: [], hasMore: false }),
      searchReviewsPage: async () => ({ entries: [own], hasMore: false }),
      updateReview: async () => undefined,
    },
  });
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  await searchFor(view, "laksa");
  const onLongPress = propAround(view.findByTestId("review-tile-mine"), "onLongPress") as (
    event?: unknown,
  ) => void;
  await act(async () => onLongPress({}));
  await act(async () => {
    useChoiceSheetStore.getState().settle("edit");
    notifyChoiceSheetClosed();
  });
  await wait(150);
  const box = Array.from(document.body.querySelectorAll("textarea")).find(
    (field) => field.value === "Old words",
  );
  assert.ok(box, "the editor opens with the review's words");
  await view.type(box as never, "New words");
  await view.press(view.findByText("Save"));
  await view.settle();
  assert.match(view.findByTestId("review-tile-mine")?.textContent ?? "", /New words/);
});

test("Post a review opens the unfinished review again, and a blank one starts fresh", async () => {
  serveWith({
    reviews: { listRecentReviewsPage: async () => ({ entries: [entry("r1")], hasMore: false }) },
  });
  const dish = getDataRepository().listPopularNearby()[0];
  const view = await renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
  useReviewDraftStore.getState().selectDish(dish.venueId, dish.id);
  useReviewDraftStore.getState().setText("Half a review");
  await view.press(view.findByLabel("Post a review"));
  assert.equal(useReviewDraftStore.getState().draft.text, "Half a review");
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, dish.id);

  useReviewDraftStore.getState().setText("");
  await view.press(view.findByLabel("Post a review"));
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, undefined);
});

// ─── The editor ──────────────────────────────────────────────────────────────

function twoDishes() {
  const dishes = getDataRepository().listPopularNearby();
  const first = dishes[0];
  const second = dishes.find((dish) => dish.venueId !== first.venueId) ?? dishes[1];
  return { first, second };
}

test("taste answers alone make a review unfinished: another dish asks before starting over", async () => {
  const { first, second } = twoDishes();
  useReviewDraftStore.getState().selectDish(first.venueId, first.id);
  useReviewDraftStore.getState().setFeltTaste(first.id, "spicy", 6);
  const titles: string[] = [];
  Alert.alert = ((title: string) => titles.push(title)) as never;
  await renderScreen(ReviewScreen as never, {
    name: "ReviewMain",
    params: { dishId: second.id, venueId: second.venueId },
  });
  assert.deepEqual(titles, ["Unfinished review"]);
  assert.deepEqual(useReviewDraftStore.getState().feltTaste.values, { spicy: 6 });
});

test("a stall menu that can't load offers Try again, not an empty menu", async () => {
  let offline = true;
  serveWith(
    {
      discovery: {
        getVenue: async () => undefined,
        listDishesByVenue: async () => {
          if (offline) throw new Error("offline");
          return [];
        },
      },
    },
    "mock",
  );
  const view = await renderScreen(ReviewScreen as never, {
    name: "ReviewMain",
    params: { venueId: "stall-not-on-this-phone" },
  });
  await view.settle();
  assert.ok(view.findByText("Couldn't load this stall's menu."));
  assert.ok(!view.findByText("Suggest a dish"));
  offline = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.ok(view.findByText("No dishes listed for this stall yet."));
  assert.ok(view.findByText("Suggest a dish"));
});

test("a picked dish that can't load offers Try again", async () => {
  const { first } = twoDishes();
  let offline = true;
  serveWith(
    {
      discovery: {
        getDish: async () => {
          if (offline) throw new Error("offline");
          return { ...first, id: "dish-not-on-this-phone", name: "Far Away Laksa" };
        },
      },
    },
    "mock",
  );
  const view = await renderScreen(ReviewScreen as never, {
    name: "ReviewMain",
    params: { dishId: "dish-not-on-this-phone", venueId: first.venueId },
  });
  await view.settle();
  assert.ok(view.findByText("Couldn't load the dish you picked."));
  offline = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.ok(view.findByText("Far Away Laksa"));
});

test("the review can't change while it is being sent, and a newer draft is left alone", async () => {
  const { first, second } = twoDishes();
  let finish: () => void = () => undefined;
  serveWith(
    {
      reviews: {
        submitReview: () =>
          new Promise((resolve) => {
            finish = () => resolve({ portfolioPostId: null });
          }),
      },
    },
    "mock",
  );
  const draft = useReviewDraftStore.getState();
  draft.selectDish(first.venueId, first.id);
  draft.setText("Words being sent");
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  const box = view.findByLabel("Your review") as HTMLTextAreaElement;
  assert.equal(box.readOnly, false);
  await view.press(view.findByText("Post"));
  assert.equal(box.readOnly, true);
  assert.equal(propAround(view.findByTestId("review-editor-fields"), "pointerEvents"), "none");

  // Cancelled out and started on another dish before the answer came.
  await act(async () => {
    useReviewDraftStore.getState().selectDish(second.venueId, second.id);
    useReviewDraftStore.getState().setText("The next review");
  });
  await act(async () => finish());
  await view.settle();
  assert.equal(useReviewDraftStore.getState().draft.text, "The next review");
});

/** Posts in public (the answer is lost), then again as Only me; returns the calls in order. */
async function retryAsOnlyMe(posted: RecentReviewFeedEntry | null, failDelete = false) {
  const { first } = twoDishes();
  const calls: string[] = [];
  let attempt = 0;
  serveWith(
    {
      reviews: {
        submitReview: async (input: SubmitReviewInput) => {
          calls.push(`submit ${input.portfolio?.visibility}`);
          attempt += 1;
          if (attempt === 1) throw new Error("Network request failed");
          return { portfolioPostId: "post" };
        },
        getReviewById: async () => posted,
        deleteReview: async (_id, options) => {
          calls.push(`delete ${options?.deleteLinkedPost}`);
          if (failDelete) throw new Error("Network request failed");
        },
      },
    },
    "mock",
  );
  const draft = useReviewDraftStore.getState();
  draft.selectDish(first.venueId, first.id);
  draft.setText("Good broth");
  const view = await renderScreen(ReviewScreen as never, { name: "ReviewMain" });
  await view.press(view.findByText("Post"));
  await view.settle();
  await view.press(view.findByLabel("Who can see it: Everyone"));
  await act(async () => {
    useChoiceSheetStore.getState().settle("private");
    notifyChoiceSheetClosed();
  });
  await wait(150);
  await view.press(view.findByText("Post"));
  await view.settle();
  return calls;
}

test("Only me after a Post that did post takes that review back first", async () => {
  assert.deepEqual(await retryAsOnlyMe(entry("posted")), [
    "submit public",
    "delete true",
    "submit private",
  ]);
  assert.equal(useReviewDraftStore.getState().draft.text, "", "saved");
});

test("Only me after a Post that never posted deletes nothing", async () => {
  assert.deepEqual(await retryAsOnlyMe(null), ["submit public", "submit private"]);
});

test("Only me is not reported as saved while the earlier review can't be taken back", async () => {
  assert.deepEqual(await retryAsOnlyMe(entry("posted"), true), ["submit public", "delete true"]);
  assert.equal(useReviewDraftStore.getState().draft.text, "Good broth", "kept for another try");
  assert.equal(useUIStore.getState().toast?.tone, "warning");
});

// ─── Review page photos ──────────────────────────────────────────────────────

test("a review photo that can't load leaves the page and the full-screen viewer", async () => {
  const photos = ["https://example.com/broken.jpg", "https://example.com/good.jpg"];
  serveWith({ reviews: { getReviewById: async () => entry("r1", { photos }) } });
  const view = await renderScreen(ReviewDetailScreen as never, {
    name: "ReviewDetail",
    params: { reviewId: "r1" },
  });
  type StubPhoto = Element & { __triggerError?: () => void };
  const failPhoto = (within: Element) =>
    act(async () =>
      (within.querySelector("[data-stub='expo-image.Image']") as StubPhoto).__triggerError?.(),
    );
  await failPhoto(view.findByLabel("Open photo 1 of 2") as Element);
  assert.ok(!view.findByLabel("Open photo 1 of 2"));
  await view.press(view.findByLabel("Open photo 1 of 1"));
  await failPhoto(view.findByTestId("review-photo-zoom-0") as Element);
  assert.ok(!view.findByLabel("Close photos"), "nothing left to show");
  assert.ok(!view.findByTestId("review-photo-hero"));
});

// ─── Sharing ─────────────────────────────────────────────────────────────────

test("a share counts only when WhatsApp or Telegram really opened", async () => {
  let works = false;
  Linking.openURL = (async () => {
    if (!works) throw new Error("no app");
    return true;
  }) as never;
  Alert.alert = (() => undefined) as never;
  const completed: string[] = [];
  const ref = createRef<never>();
  const view = await render(
    createElement(ReviewShareSheet, {
      activeReview: {
        reviewId: "r1",
        postId: "",
        title: "Laksa",
        subtitle: "",
        imageUrl: "",
        authorName: "Emma",
        message: "Laksa",
        link: "https://usehungry.com/r/r1",
      },
      innerRef: ref as never,
      bottomInset: 0,
      onDismiss: () => undefined,
      onShared: () => undefined,
      onShareCompleted: (channel) => completed.push(channel),
    }),
  );
  await act(async () => (ref.current as { present?: () => void } | null)?.present?.());
  const target = { kind: "dish" as const, id: "d1", message: "Laksa", url: "https://x.sg/d1" };
  const shares = () =>
    getTrackedAnalyticsEvents().filter((event) => event.event.endsWith("_shared")).length;

  await view.press(view.findByLabel("Share on WhatsApp"));
  await view.press(view.findByLabel("Share on Telegram"));
  await shareLink(target, "whatsapp");
  await shareLink(target, "telegram");
  assert.deepEqual(completed, []);
  assert.equal(shares(), 0);

  works = true;
  await view.press(view.findByLabel("Share on WhatsApp"));
  await view.press(view.findByLabel("Share on Telegram"));
  await shareLink(target, "whatsapp");
  assert.deepEqual(completed, ["whatsapp", "telegram"]);
  assert.equal(shares(), 3);
});

test("ReviewScreen dish picker passes a fallback placeholder to AccessibleImage", () => {
  const source = readFileSync("src/app/screens/review/ReviewScreen.tsx", "utf8");
  assert.match(source, /<AccessibleImage[\s\S]*?fallback=\{placeholder\}/);
});
