// The Reviews page's tabs and sorts, read through useReviewBrowse: Everyone, Following and For you,
// Newest, Most liked and Nearest, what each asks the server for, and where people to follow stand.
// Run with `node scripts/test-render.mjs src/app/screens/review/reviewSections.render.test.tsx`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { ReviewFeedScreen } from "@/app/screens/review/ReviewFeedScreen";
import { getServiceProvider, setServiceProvider } from "@/lib/services/serviceProvider";
import type {
  HungryService,
  RecentReviewFeedEntry,
  SortedReviewsOptions,
} from "@/lib/services/types";
import { notifyChoiceSheetClosed, useChoiceSheetStore } from "@/store/useChoiceSheetStore";
import { useLocationStore } from "@/store/useLocationStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const baseProvider = getServiceProvider();
const HERE = { latitude: 1.2803, longitude: 103.8448 };

beforeEach(async () => {
  await enterScenario("user");
  useLocationStore.setState({
    permission: "denied",
    currentLocation: undefined,
    manualCoordinate: undefined,
  });
});
afterEach(async () => {
  await cleanup();
  setServiceProvider(baseProvider);
  useChoiceSheetStore.getState().settle(null);
});

function entry(id: string, minutesAgo: number, helpfulCount = 0): RecentReviewFeedEntry {
  return {
    review: {
      id,
      authorId: `user-${id}`,
      authorName: `Diner ${id}`,
      rating: 4,
      createdAt: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
      text: "Silky noodles.",
      tags: [],
      wouldRecommend: true,
      photos: [],
      helpfulCount,
    },
    dishId: `dish-${id}`,
    dishName: "Katong Laksa",
    venueId: "venue-1",
    venueName: "Laksa Stall",
  };
}

/** Eight newest reviews, and a server that answers each sorted view with `sorted`. */
function serve(
  sorted: (
    options: SortedReviewsOptions,
  ) => Partial<Awaited<ReturnType<HungryService["reviews"]["listSortedReviewsPage"]>>>,
) {
  const asked: SortedReviewsOptions[] = [];
  const base = getServiceProvider();
  setServiceProvider({
    ...base,
    mode: "supabase",
    service: {
      ...base.service,
      reviews: {
        ...base.service.reviews,
        listRecentReviewsPage: async () => ({
          entries: Array.from({ length: 8 }, (_, index) => entry(`n${index}`, index, index)),
          hasMore: false,
        }),
        listSortedReviewsPage: async (options) => {
          asked.push(options);
          return { entries: [], hasMore: false, nextOffset: 0, complete: true, ...sorted(options) };
        },
      },
    },
  });
  return asked;
}

const open = () => renderScreen(ReviewFeedScreen as never, { name: "Reviews" });
const tiles = (view: RenderResult) =>
  Array.from(view.container.querySelectorAll('[data-testid^="review-tile-"]')).map((node) =>
    (node.getAttribute("data-testid") ?? "").replace("review-tile-", ""),
  );

async function pickSort(view: RenderResult, sort: string) {
  await view.press(view.findByLabel(/^Sort: /));
  await act(async () => {
    useChoiceSheetStore.getState().settle(sort);
    notifyChoiceSheetClosed();
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
  await view.settle();
}

test("Most liked asks the server over every review and keeps its order", async () => {
  const asked = serve(() => ({ entries: [entry("old", 9000, 40), entry("n1", 1, 2)] }));
  const view = await open();
  assert.equal(tiles(view)[0], "n0", "newest first");
  assert.equal(asked.length, 0, "the newest reviews need no sorted read");
  await pickSort(view, "liked");
  assert.deepEqual(
    asked.map(({ scope, sort }) => [scope, sort]),
    [["everyone", "liked"]],
  );
  assert.deepEqual(tiles(view), ["old", "n1"]);
  assert.ok(view.findByLabel("Sort: Most liked"));
  await pickSort(view, "newest");
  assert.equal(tiles(view)[0], "n0");
});

test("a server that cannot sort yet: the newest reviews are sorted here, and the page says so", async () => {
  const asked = serve(() => ({
    entries: [entry("a", 1, 1), entry("b", 2, 7)],
    hasMore: true,
    complete: false,
  }));
  const view = await open();
  await pickSort(view, "liked");
  assert.deepEqual(tiles(view), ["b", "a"]);
  assert.match(view.text(), /From the newest 2 reviews\./);
  assert.equal(asked[1]?.limit, 100, "more of them make a better sort");
});

test("Nearest needs a location, and sends one only then", async () => {
  const asked = serve(() => ({ entries: [entry("close", 5)] }));
  const view = await open();
  await pickSort(view, "nearest");
  assert.equal(asked.length, 0);
  assert.equal(useUIStore.getState().toast?.message, "Turn on location to sort by nearest.");
  await act(async () => {
    useLocationStore.setState({ permission: "granted", currentLocation: HERE });
  });
  await pickSort(view, "nearest");
  assert.deepEqual(asked[0].near, HERE);
  assert.deepEqual(tiles(view), ["close"]);
});

test("Following shows only the people you follow, and explains itself when empty", async () => {
  let following = [entry("friend", 30)];
  const asked = serve(() => ({ entries: following }));
  const view = await open();
  await view.press(view.findByLabel("Show reviews from people you follow"));
  await view.settle();
  assert.equal(asked[0].scope, "following");
  assert.deepEqual(tiles(view), ["friend"]);
  await cleanup();

  following = [];
  const empty = await open();
  await empty.press(empty.findByLabel("Show reviews from people you follow"));
  await empty.settle();
  assert.match(empty.text(), /Follow people to see their reviews/);
  assert.ok(empty.findByTestId("reviewers-rail"), "with people to follow right there");
  await empty.press(empty.findByText("See everyone's reviews"));
  assert.equal(tiles(empty)[0], "n0");
});

test("a guest's Following asks them to sign in and reads nothing", async () => {
  const asked = serve(() => ({}));
  await act(async () => useSessionStore.setState({ isAuthenticated: false }));
  const view = await open();
  await view.press(view.findByLabel("Show reviews from people you follow"));
  await view.settle();
  assert.match(view.text(), /See what your friends eat/);
  assert.equal(asked.length, 0);
});

test("a failed Following offers to try again", async () => {
  let offline = true;
  serve(() => {
    if (offline) throw new Error("offline");
    return { entries: [entry("friend", 30)] };
  });
  const view = await open();
  await view.press(view.findByLabel("Show reviews from people you follow"));
  await view.settle();
  assert.match(view.text(), /Couldn't load reviews/);
  offline = false;
  await view.press(view.findByText("Try again"));
  await view.settle();
  assert.deepEqual(tiles(view), ["friend"]);
});

test("the page opens on a review, with people to follow after the third one", async () => {
  serve(() => ({}));
  const view = await open();
  const rail = view.findByTestId("reviewers-rail");
  assert.ok(rail);
  const isBefore = (id: string) =>
    Boolean(
      view.findByTestId(`review-tile-${id}`)!.compareDocumentPosition(rail) &
      window.Node.DOCUMENT_POSITION_FOLLOWING,
    );
  assert.equal(isBefore("n2"), true);
  assert.equal(isBefore("n3"), false);
});
