import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import {
  getServiceProvider,
  resetServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { resetSharedReads } from "@/lib/services/supabase/shareInFlight";
import type { RecentReviewFeedEntry, RecentReviewFeedPage } from "@/lib/services/types";
import { clearCachedReads } from "@/store/useReadCacheStore";
import {
  loadReviewFeedFirstPage,
  readRememberedReviewFeed,
  REVIEW_FEED_REMEMBERED_ENTRIES,
  rememberReviewFeed,
  warmReviewFeed,
} from "./reviewFeedCache";

beforeEach(() => {
  clearCachedReads();
  resetSharedReads();
});
afterEach(() => resetServiceProvider());

function entry(index: number): RecentReviewFeedEntry {
  return {
    review: {
      id: `r${index}`,
      dishId: `d${index}`,
      authorName: "Sam",
      rating: 5,
      createdAt: new Date(Date.UTC(2026, 11, 8, 0, 0, 100 - index)).toISOString(),
      text: "good",
      tags: [],
      wouldRecommend: true,
      photos: [],
    } as RecentReviewFeedEntry["review"],
    dishId: `d${index}`,
    dishName: "Dish",
    venueId: "v1",
    venueName: "Stall",
  };
}

function install(page: RecentReviewFeedPage, options: { fail?: boolean } = {}) {
  const calls: unknown[] = [];
  const provider = getServiceProvider();
  setServiceProvider({
    ...provider,
    service: {
      ...provider.service,
      reviews: {
        ...provider.service.reviews,
        listRecentReviewsPage: async (request) => {
          calls.push(request);
          await new Promise((resolve) => setTimeout(resolve, 5));
          if (options.fail) throw new Error("offline");
          return page;
        },
      },
    },
  });
  return calls;
}

test("nothing is remembered before a first load", () => {
  assert.equal(readRememberedReviewFeed("user-a"), undefined);
});

test("a first page is remembered per account, cut to the top entries, with a cursor after the last kept", () => {
  const entries = Array.from({ length: 50 }, (_, index) => entry(index));
  rememberReviewFeed("user-a", { entries, hasMore: false });
  const remembered = readRememberedReviewFeed("user-a");
  assert.equal(remembered?.entries.length, REVIEW_FEED_REMEMBERED_ENTRIES);
  // Older reviews exist beyond the cut, so the grid may ask for more.
  assert.equal(remembered?.hasMore, true);
  const last = entries[REVIEW_FEED_REMEMBERED_ENTRIES - 1];
  assert.deepEqual(remembered?.nextCursor, {
    before: last.review.createdAt,
    beforeId: last.review.id,
  });
  assert.equal(readRememberedReviewFeed("user-b"), undefined);
});

test("an empty page is never remembered over a good one", () => {
  rememberReviewFeed("user-a", { entries: [entry(1)], hasMore: false });
  rememberReviewFeed("user-a", { entries: [], hasMore: false });
  assert.equal(readRememberedReviewFeed("user-a")?.entries.length, 1);
});

test("Splash's warm-up and the tab share one request, and the answer is remembered", async () => {
  const calls = install({ entries: [entry(1), entry(2)], hasMore: false });
  const warm = warmReviewFeed("user-a");
  const tab = loadReviewFeedFirstPage("user-a");
  await Promise.all([warm, tab]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { limit: 50 });
  assert.equal(readRememberedReviewFeed("user-a")?.entries.length, 2);
  // After the answer lands the next open asks again, so the grid is never served from memory alone.
  await loadReviewFeedFirstPage("user-a");
  assert.equal(calls.length, 2);
});

test("a failed warm-up never throws and remembers nothing", async () => {
  install({ entries: [entry(1)], hasMore: false }, { fail: true });
  await warmReviewFeed("user-a");
  assert.equal(readRememberedReviewFeed("user-a"), undefined);
});
