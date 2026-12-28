// Share and like on a Reviews card. Run with
// `node scripts/test-render.mjs src/components/review/ReviewCardActions.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { createElement } from "react";
import { Share } from "react-native";

import { ReviewCardActions } from "@/components/review/ReviewCardActions";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import type { ReviewHelpfulState } from "@/features/review/reviewHelpful";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const reviews = getHungryService().reviews;
const originalVote = reviews.setReviewHelpful;
const originalShare = Share.share;

beforeEach(() => enterScenario("user"));
afterEach(async () => {
  reviews.setReviewHelpful = originalVote;
  Share.share = originalShare;
  await cleanup();
});

let nextId = 0;
async function actions(props: { isOwn?: boolean; review?: object } = {}) {
  const changes: [string, ReviewHelpfulState][] = [];
  const id = `card-${(nextId += 1)}`;
  const item = {
    review: { id, authorName: "Emma", helpfulCount: 0, photos: [], text: "", ...props.review },
    dishName: "Katong Laksa",
    venueName: "Laksa Stall",
  } as unknown as ReviewFeedItem;
  const view = await render(
    createElement(ReviewCardActions, {
      item,
      isOwn: props.isOwn ?? false,
      onLikeChange: (reviewId, state) => changes.push([reviewId, state]),
    }),
  );
  return { changes, id, view };
}

test("share, save the dish, then like at the right end", async () => {
  const { view } = await actions();
  const labels = Array.from(view.container.querySelectorAll("[aria-label]")).map((node) =>
    node.getAttribute("aria-label"),
  );
  assert.deepEqual(labels, ["Share Emma's review", "Save Katong Laksa", "Like Emma's review"]);
});

test("a like is saved, counted and told to the list", async () => {
  const sent: boolean[] = [];
  reviews.setReviewHelpful = async (_id, helpful) => void sent.push(helpful);
  const { changes, id, view } = await actions();
  await view.press(view.findByLabel("Like Emma's review"));
  await view.settle();
  assert.deepEqual(sent, [true]);
  assert.ok(view.findByLabel("Like Emma's review, 1 like"));
  assert.deepEqual(changes, [[id, { helpful: true, count: 1 }]]);
});

test("a like that fails to save is taken back, here and in the list", async () => {
  reviews.setReviewHelpful = async () => {
    throw new Error("offline");
  };
  const { changes, view } = await actions();
  await view.press(view.findByLabel("Like Emma's review"));
  await view.settle();
  assert.ok(view.findByLabel("Like Emma's review"));
  assert.deepEqual(changes.at(-1)?.[1], { helpful: false, count: 0 });
  assert.match(useUIStore.getState().toast?.message ?? "", /Could not save your vote/);
});

test("share sends a link to the review, and a failure is said", async () => {
  const shared: string[] = [];
  Share.share = (async (content: { message?: string }) => {
    shared.push(content.message ?? "");
    if (shared.length > 1) throw new Error("no share sheet");
    return { action: Share.sharedAction };
  }) as typeof Share.share;
  const { id, view } = await actions();
  await view.press(view.findByLabel("Share Emma's review"));
  await view.settle();
  assert.match(shared[0], /Emma reviewed Katong Laksa at Laksa Stall on Hungry/);
  assert.match(shared[0], new RegExp(`/review/${id}`));
  await view.press(view.findByLabel("Share Emma's review"));
  await view.settle();
  assert.equal(useUIStore.getState().toast?.message, "Couldn't open sharing. Try again.");
});

test("your own review can be shared, not liked", async () => {
  const { view } = await actions({ isOwn: true });
  assert.ok(view.findByLabel("Share Emma's review"));
  assert.ok(!view.findByLabel("Like Emma's review"));
});

test("a hidden review cannot be shared", async () => {
  const { view } = await actions({ review: { moderationState: "hidden" } });
  assert.ok(!view.findByLabel("Share Emma's review"));
});
