import assert from "node:assert/strict";
import test from "node:test";

import { reviewSortLabel, sortReviewItems } from "@/features/review/reviewSort";

const item = (
  id: string,
  createdAt: string,
  helpfulCount: number,
  rating: number,
  km?: number,
) => ({
  review: { id, createdAt, helpfulCount, rating },
  km,
});
const items = [
  item("a", "2026-10-01T00:00:00Z", 5, 5, 3),
  item("b", "2026-10-03T00:00:00Z", 0, 0),
  item("c", "2026-10-02T00:00:00Z", 5, 2, 1),
];
const ids = (sort: Parameters<typeof sortReviewItems>[1]) =>
  sortReviewItems(items, sort, (entry) => entry.km)
    .map((entry) => entry.review.id)
    .join("");

test("each sort gives the server's order, ties newest first", () => {
  assert.equal(ids("newest"), "bca");
  assert.equal(ids("liked"), "cab");
  assert.equal(ids("nearest"), "cab", "a review with no known distance is last");
  assert.equal(ids("highest"), "acb");
  assert.equal(ids("lowest"), "cab", "an unrated review is last");
  assert.deepEqual(
    items.map((entry) => entry.review.id),
    ["a", "b", "c"],
    "the input is left alone",
  );
});

test("with no distances at all, nearest falls back to newest", () => {
  assert.equal(
    sortReviewItems(items, "nearest")
      .map((entry) => entry.review.id)
      .join(""),
    "bca",
  );
});

test("every sort on the Reviews page has its name", () => {
  assert.equal(reviewSortLabel("newest"), "Newest");
  assert.equal(reviewSortLabel("liked"), "Most liked");
  assert.equal(reviewSortLabel("nearest"), "Nearest");
});

test("missing likes count as none, a bad date is oldest, and the same instant sorts by id", () => {
  const odd = [
    { review: { id: "x", createdAt: "not a date", helpfulCount: undefined, rating: 3 } },
    { review: { id: "y", createdAt: "2026-10-01T00:00:00Z", helpfulCount: undefined, rating: 3 } },
    { review: { id: "z", createdAt: "2026-10-01T00:00:00Z", helpfulCount: 1, rating: 3 } },
  ];
  const order = (sort: Parameters<typeof sortReviewItems>[1]) =>
    [odd, [...odd].reverse()].map((list) =>
      sortReviewItems(list as never, sort)
        .map((entry: { review: { id: string } }) => entry.review.id)
        .join(""),
    );
  assert.deepEqual(order("newest"), ["zyx", "zyx"]);
  assert.deepEqual(order("liked"), ["zyx", "zyx"]);
  assert.deepEqual(order("lowest"), ["zyx", "zyx"]);
});
