// One card on the Reviews page. Run with
// `node scripts/test-render.mjs src/components/review/ReviewFeedCard.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { act, createElement } from "react";

import { ReviewFeedCard } from "@/components/review/ReviewFeedCard";
import { ReviewPickRow } from "@/components/review/ReviewFirstList";
import type { ReviewFeedItem } from "@/features/review/reviewFeed";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

const PHOTO = "https://example.com/a.jpg";

function item(review: Partial<ReviewFeedItem["review"]> = {}) {
  return {
    review: {
      id: "r1",
      authorName: "Emma",
      rating: 4,
      createdAt: "2026-12-20T00:00:00.000Z",
      text: "Rich broth.",
      tags: ["Spicy", "Creamy", "Smoky", "Sweet"],
      photos: [PHOTO],
      ...review,
    },
    dishId: "d1",
    dishName: "Katong Laksa",
    venueName: "Laksa Stall",
    venueId: "v1",
    interactionId: "i1",
  } as ReviewFeedItem;
}

const card = (review?: Partial<ReviewFeedItem["review"]>, props: object = {}) =>
  render(
    createElement(ReviewFeedCard, {
      item: item(review),
      index: 0,
      dateLabel: "3 days ago",
      holdAction: null,
      onPress: () => undefined,
      onLongPress: () => undefined,
      isOwn: false,
      onLikeChange: () => undefined,
      ...props,
    }),
  );

const photoOf = (view: Awaited<ReturnType<typeof card>>) =>
  view.container.querySelector<HTMLElement & { __triggerError?: () => void }>(
    `[data-uri="${PHOTO}"]`,
  );

test("a card reads photo, dish, stall, date and words, then who wrote it and their stars", async () => {
  const view = await card();
  assert.match(view.text(), /Katong Laksa.*Laksa Stall\s· 3 days ago.*Rich broth\..*Emma/);
  assert.ok(view.findByLabel("Rated 4 out of 5"));
  assert.ok(photoOf(view));
  assert.ok(
    view.findByLabel(
      "Emma's review of Katong Laksa at Laksa Stall, rated 4 of 5, 3 days ago. Rich broth.",
    ),
  );
});

test("the card shows the full photo, not its small copy", async () => {
  const view = await card({ photoThumbnails: ["https://example.com/a-small.jpg"] });
  assert.ok(photoOf(view));
});

test("without a photo the words are quoted and there is no picture", async () => {
  const view = await card({ photos: [] });
  assert.ok(view.findByText("“Rich broth.”"));
  assert.equal(photoOf(view), null);
});

test("a photo that fails to load turns the card into a text card, not a grey box", async () => {
  const view = await card();
  await act(async () => {
    photoOf(view)?.__triggerError?.();
  });
  assert.equal(photoOf(view), null);
  assert.ok(view.findByText("“Rich broth.”"));
});

test("no words shows up to three tags; no stars shows none", async () => {
  const view = await card({ text: " ", rating: 0 });
  assert.ok(view.findByText("Spicy · Creamy · Smoky"));
  assert.equal(view.findByLabel(/^Rated/), null);
  assert.doesNotMatch(view.html(), /rated 0/);
});

test("a tap opens the review with its place in the list", async () => {
  const opened: unknown[] = [];
  const view = await card(undefined, {
    index: 3,
    onPress: (pressed: ReviewFeedItem, index: number) => opened.push([pressed.review.id, index]),
  });
  await view.press(view.findByTestId("review-tile-r1"));
  assert.deepEqual(opened, [["r1", 3]]);
});

test("ReviewPickRow names what to review and where", async () => {
  let pressed = 0;
  const view = await render(
    createElement(ReviewPickRow, {
      title: "Laksa",
      subtitle: "Nam Sing",
      accessibilityLabel: "Review Laksa from Nam Sing",
      onPress: () => (pressed += 1),
    }),
  );
  assert.match(view.text(), /Laksa.*Nam Sing.*Review/);
  await view.press(view.findByLabel("Review Laksa from Nam Sing"));
  assert.equal(pressed, 1);
});
