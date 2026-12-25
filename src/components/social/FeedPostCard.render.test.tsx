// One post card: with a photo, and as a text card when the post has none.
// Run with `node scripts/test-render.mjs src/components/social/FeedPostCard.render.test.tsx`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { FeedPostCard, type FeedPostCardActions } from "@/components/social/FeedPostCard";
import type { HomeFeedItem } from "@/features/home/feed";

const opened: string[] = [];
const noop = () => undefined;
const actions: FeedPostCardActions = {
  like: noop,
  save: noop,
  share: noop,
  openComments: noop,
  openMenu: noop,
  toggleFollow: noop,
  openProfile: noop,
  openDish: (item) => opened.push(item.id),
  openVenue: noop,
  prefetchProfile: noop,
  prefetchVenue: noop,
  prefetchDish: noop,
};

function post(overrides: Partial<HomeFeedItem> = {}): HomeFeedItem {
  return {
    id: "p1",
    authorId: "mei",
    authorName: "Mei",
    authorAvatarUrl: "",
    mediaType: "photo",
    mediaUrl: "",
    mediaUrls: [],
    caption: "Lovely smoky noodles",
    dishIds: ["d1"],
    createdAt: "2026-12-20T10:00:00Z",
    venueId: "v1",
    buildingId: "b1",
    venue: { id: "v1", name: "Hill Street", floor: "", unitNumber: "" },
    dishes: [{ id: "d1", name: "Char Kway Teow", tasteTags: [] }],
    ...overrides,
  } as unknown as HomeFeedItem;
}

const card = (item: HomeFeedItem) =>
  render(
    createElement(FeedPostCard, {
      item,
      actions,
      isVideoActive: false,
      canAccessMap: false,
      canShowFollow: false,
      commentsEnabled: false,
      viewerId: "me",
    }),
  );

beforeEach(async () => {
  await enterScenario("user");
  opened.length = 0;
});
afterEach(cleanup);

test("a post without a photo is a card with the dish, stall and stars, and opens the dish", async () => {
  const view = await card(post({ rating: 4 }));
  const button = view.findByLabel("Open Char Kway Teow at Hill Street, rated 4 out of 5");
  assert.ok(button);
  assert.ok(view.findByText("Lovely smoky noodles"));
  await view.press(button);
  assert.deepEqual(opened, ["p1"]);
});

test("the dish name is not repeated as the caption, and no stars show without a rating", async () => {
  const view = await card(post({ caption: "Char Kway Teow" }));
  assert.equal(view.text().split("Char Kway Teow").length - 1, 1);
  assert.equal(view.findByLabel("Rated 0 out of 5"), null);
});

test("a post with a photo keeps the photo layout", async () => {
  const photo = "https://example.com/a.jpg";
  const view = await card(post({ mediaUrl: photo, mediaUrls: [photo] }));
  assert.equal(view.findByTestId("post-text-card-p1"), null);
  assert.ok(view.findByLabel("Open Char Kway Teow"), "the dish name sits over the photo");
});
