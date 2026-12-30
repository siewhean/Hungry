import assert from "node:assert/strict";
import test from "node:test";

import {
  buildReviewSummary,
  filterReviews,
  isWrittenReview,
  ratingsHeadline,
  sortReviews,
} from "@/features/detail/dishReviewSummary";
import type { Review } from "@/types/domain";

function review(id: string, over: Partial<Review> = {}): Review {
  return {
    id,
    authorName: "Diner",
    rating: 4,
    createdAt: "2026-10-20T10:00:00.000Z",
    text: "ok",
    tags: [],
    wouldRecommend: true,
    photos: [],
    ...over,
  };
}

const reviews = [
  review("a", { rating: 5, createdAt: "2026-10-01T00:00:00Z", helpfulCount: 1, tags: ["Crispy"] }),
  review("b", { rating: 2, createdAt: "2026-10-03T00:00:00Z", helpfulCount: 7, photos: ["p.jpg"] }),
  review("c", {
    rating: 4,
    createdAt: "2026-10-02T00:00:00Z",
    tags: ["crispy", "Crispy", "Salty"],
  }),
  review("d", { rating: 5, createdAt: "2026-10-02T00:00:00Z", tags: ["Crispy", "Salty"] }),
];

test("each sort orders the same reviews differently and never mutates the input", () => {
  const before = reviews.map((entry) => entry.id).join();
  assert.deepEqual(
    sortReviews(reviews, "newest").map((entry) => entry.id),
    ["b", "c", "d", "a"],
  );
  assert.deepEqual(
    sortReviews(reviews, "helpful").map((entry) => entry.id),
    ["b", "a", "c", "d"],
  );
  assert.equal(reviews.map((entry) => entry.id).join(), before);
});

test("With photos keeps only reviews that have photos", () => {
  assert.deepEqual(
    filterReviews(reviews, { withPhotos: true }).map((entry) => entry.id),
    ["b"],
  );
  assert.equal(filterReviews(reviews, { withPhotos: false }).length, 4);
});

test("a tapped star keeps only the reviews with that many stars", () => {
  assert.deepEqual(
    filterReviews(reviews, { withPhotos: false, stars: 5 }).map((entry) => entry.id),
    ["a", "d"],
  );
  assert.deepEqual(filterReviews(reviews, { withPhotos: true, stars: 5 }), []);
  assert.equal(filterReviews(reviews, { withPhotos: false, stars: null }).length, 4);
});

test("the summary counts stars and lists tags several diners used", () => {
  const summary = buildReviewSummary(reviews);
  assert.deepEqual(summary.counts, [0, 1, 0, 1, 2]);
  assert.equal(summary.total, 4);
  // "crispy" twice in one review counts once: a, c and d make three.
  assert.deepEqual(summary.mentioned, [
    { tag: "Crispy", count: 3 },
    { tag: "Salty", count: 2 },
  ]);
});

test("a tag only one diner used is not 'mentioned'", () => {
  assert.deepEqual(buildReviewSummary([review("x", { tags: ["Rich"] })]).mentioned, []);
});

test("the headline separates star ratings from written reviews", () => {
  assert.equal(ratingsHeadline(118, 1), "118 ratings · 1 written review");
  assert.equal(ratingsHeadline(118, 3), "118 ratings · 3 written reviews");
  assert.equal(ratingsHeadline(118, 0), "118 ratings");
  assert.equal(ratingsHeadline(4, 4), "4 reviews");
  assert.equal(ratingsHeadline(1, 1), "1 review");
  assert.equal(ratingsHeadline(0, 0), "No ratings yet");
  assert.equal(ratingsHeadline(120, 50, true), "120 ratings · 50+ written reviews");
});

test("reviews with a bad date, no like count or no tags still sort and count", () => {
  const odd = [
    review("late", { createdAt: "not a date", helpfulCount: undefined }),
    review("same2", { createdAt: "2026-10-05T00:00:00Z", helpfulCount: undefined }),
    review("same1", { createdAt: "2026-10-05T00:00:00Z", tags: undefined as never, rating: 0 }),
  ];
  // Two reviews at the same instant keep one fixed order, by id.
  for (const list of [odd, [...odd].reverse()]) {
    assert.deepEqual(
      sortReviews(list, "newest").map((entry) => entry.id),
      ["same1", "same2", "late"],
    );
  }
  // A review without a star rating is not counted in the bars.
  assert.equal(buildReviewSummary(odd).total, 2);
});

test("mentioned tags are at most five, most used first, then by name", () => {
  const tags = ["Zesty", "Crisp", "Rich", "Hot", "Sweet", "Sour"];
  const all = [
    review("1", { tags: [...tags, " "] }),
    review("2", { tags }),
    review("3", { tags: ["Zesty"] }),
  ];
  assert.deepEqual(
    buildReviewSummary(all).mentioned.map((entry) => entry.tag),
    ["Zesty", "Crisp", "Hot", "Rich", "Sour"],
  );
});

test("only words or a photo make a written review", () => {
  assert.equal(isWrittenReview({ text: "  ", photos: [] }), false);
  assert.equal(isWrittenReview({ text: "Good", photos: [] }), true);
  assert.equal(isWrittenReview({ text: "", photos: ["p.jpg"] }), true);
  assert.equal(isWrittenReview({ text: undefined as never, photos: undefined as never }), false);
});

test("written reviews are counted alone while the rating total is still missing", () => {
  assert.equal(ratingsHeadline(0, 1), "1 written review");
  assert.equal(ratingsHeadline(0, 2, true), "2+ written reviews");
  assert.equal(ratingsHeadline(1, 0), "1 rating");
});
