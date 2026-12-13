import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import {
  getHungryService,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { RecentReviewFeedPage } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
import {
  clearReviewFeedWarmCache,
  getCachedReviewFeedPage,
  loadWarmReviewFeedPage,
  subscribeWarmReviewFeed,
  warmReviewFeed,
} from "@/features/review/warmReviewFeed";

const originalProvider = getServiceProvider();
const originalList = getHungryService().reviews.listRecentReviewsPage;

afterEach(() => {
  clearReviewFeedWarmCache();
  setServiceProvider(originalProvider);
  getHungryService().reviews.listRecentReviewsPage = originalList;
});

function samplePage(id = "rev-1"): RecentReviewFeedPage {
  return {
    entries: [
      {
        dishId: "dish-1",
        dishName: "Chicken Rice",
        venueId: "ven-1",
        venueName: "Tian Tian",
        review: {
          id,
          dishId: "dish-1",
          venueId: "ven-1",
          authorName: "Mei",
          rating: 5,
          createdAt: "2026-12-01T00:00:00Z",
          text: "Silky chicken",
          tags: [],
          wouldRecommend: true,
          photos: ["https://example.com/full.jpg"],
          photoThumbnails: ["https://example.com/thumb.jpg"],
        },
      },
    ],
    hasMore: false,
  };
}

test("warmReviewFeed dedupes concurrent requests and populates the cache", async () => {
  setServiceProvider({ ...originalProvider, mode: "supabase" });
  let calls = 0;
  getHungryService().reviews.listRecentReviewsPage = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return samplePage();
  };

  await Promise.all([warmReviewFeed(), warmReviewFeed()]);
  assert.equal(calls, 1);

  const cached = getCachedReviewFeedPage();
  assert.ok(cached);
  assert.equal(cached.page.entries[0]?.review.id, "rev-1");

  // Second load hits cache without another RPC.
  const second = await loadWarmReviewFeedPage();
  assert.equal(calls, 1);
  assert.equal(second.entries[0]?.review.id, "rev-1");
});

test("warmReviewFeed swallows errors and invalidates cache on scope change", async () => {
  setServiceProvider({ ...originalProvider, mode: "supabase" });
  getHungryService().reviews.listRecentReviewsPage = async () => {
    throw new Error("network down");
  };

  await assert.doesNotReject(warmReviewFeed());
  assert.equal(getCachedReviewFeedPage(), null);

  getHungryService().reviews.listRecentReviewsPage = async () => samplePage("rev-2");
  await warmReviewFeed();
  assert.ok(getCachedReviewFeedPage());

  // Changing the authenticated user invalidates the cached page via catalogRequestScope.
  const prevUserId = useSessionStore.getState().authenticatedUserId;
  useSessionStore.setState({ authenticatedUserId: "user-scope-test-next" });
  assert.equal(getCachedReviewFeedPage(), null);
  useSessionStore.setState({ authenticatedUserId: prevUserId });
});

test("subscribeWarmReviewFeed notifies listeners when warmReviewFeed populates cache", async () => {
  setServiceProvider({ ...originalProvider, mode: "supabase" });
  getHungryService().reviews.listRecentReviewsPage = async () => samplePage("rev-sub");
  let notifications = 0;
  const unsubscribe = subscribeWarmReviewFeed(() => {
    notifications += 1;
  });
  try {
    await warmReviewFeed();
    assert.equal(notifications, 1);
    assert.equal(getCachedReviewFeedPage()?.page.entries[0]?.review.id, "rev-sub");
  } finally {
    unsubscribe();
  }
});
