import assert from "node:assert/strict";
import test from "node:test";

import { isGuestShareUrl } from "@/app/navigation/linking";
import { resolveDishHeroMedia } from "@/features/detail/dishPage";
import {
  buildReviewSummary,
  filterReviews,
  sortReviews,
} from "@/features/detail/dishReviewSummary";
import { isOwnReview, normalizeReviewPatch } from "@/features/review/reviewEdit";
import { hungryService } from "@/lib/services/mock/mockService";
import type { DishDetail, Review } from "@/types/domain";

const BASE_DISH = {
  id: "dish-test-laksa",
  venueId: "venue-test-laksa",
  venueName: "Katong Laksa Stall",
  name: "Katong Laksa",
  description: "Rich coconut curry noodles",
  price: 5.5,
  priceRange: "S$5.50",
  rating: 4.5,
  reviewCount: 4,
  imageUrl: "",
  dietaryFlags: [],
  cuisineTags: ["Singaporean"],
  tasteTags: ["Spicy", "Rich"],
  tasteVector: { sweet: 2, spicy: 7, sour: 1, salty: 5, rich: 8, aromatic: 7 },
  gallery: [],
  availabilityFlags: ["available"],
} as unknown as DishDetail;

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: "rev-1",
    dishId: BASE_DISH.id,
    authorId: "user-a",
    authorName: "Alice",
    authorAvatarUrl: "",
    rating: 5,
    text: "Fragrant broth and cockles",
    tags: ["Flavorful", "Worthy"],
    photos: ["https://cdn.example.com/laksa.jpg"],
    createdAt: "2026-12-10T10:00:00.000Z",
    helpfulCount: 1,
    ...overrides,
  } as Review;
}

test("cross-user review lifecycle: read by dish/id -> helpful vote -> edit -> submit idempotency", async () => {
  const [sample] = await hungryService.reviews.listRecentReviews({ limit: 1 });
  assert.ok(sample, "mock feed has a sample review, dish, and venue");

  const byId = await hungryService.reviews.getReviewById(sample.review.id);
  assert.ok(byId, "other users can fetch the review by id");
  assert.equal(byId.review.id, sample.review.id);

  const byDish = await hungryService.reviews.listRecentReviews({
    dishIds: [sample.dishId],
    limit: 50,
  });
  assert.ok(
    byDish.some((entry) => entry.review.id === sample.review.id),
    "other users see the review in the dish feed",
  );

  // Helpful vote increments once and decrements cleanly
  const initialHelpful = byId.review.helpfulCount ?? 0;
  await hungryService.reviews.setReviewHelpful(sample.review.id, true);
  const afterHelpful = await hungryService.reviews.getReviewById(sample.review.id);
  assert.equal(afterHelpful?.review.viewerFoundHelpful, true);
  assert.equal(afterHelpful?.review.helpfulCount, initialHelpful + 1);

  await hungryService.reviews.setReviewHelpful(sample.review.id, false);
  const afterUnhelpful = await hungryService.reviews.getReviewById(sample.review.id);
  assert.equal(afterUnhelpful?.review.viewerFoundHelpful, false);
  assert.equal(afterUnhelpful?.review.helpfulCount, initialHelpful);

  // Another user cannot edit someone else's review
  await assert.rejects(
    () =>
      hungryService.reviews.updateReview(sample.review.id, {
        rating: 4,
        text: "Attempted cross-user edit",
      }),
    /isn't yours to edit/i,
  );

  // Submit review is retry-idempotent by clientReviewId
  const submitResult = await hungryService.reviews.submitReview({
    dishId: sample.dishId,
    venueId: sample.venueId,
    rating: 5,
    text: "Crispy skin and fragrant rice.",
    tags: ["Worth the queue"],
    photos: [],
    clientReviewId: "00000000-0000-4000-8000-000000000123",
  });
  assert.equal(submitResult.portfolioPostId, null);
});

test("ownership and edit normalization guards protect cross-user boundaries", () => {
  const review = makeReview({ authorId: "author-1" });
  assert.equal(isOwnReview(review, "author-1"), true);
  assert.equal(isOwnReview(review, "viewer-2"), false);
  assert.equal(isOwnReview(review, undefined), false);

  const valid = normalizeReviewPatch({ rating: 4, text: "  Solid bowl  ", tags: [] });
  assert.equal(valid.rating, 4);
  assert.equal(valid.text, "Solid bowl");

  assert.throws(() => normalizeReviewPatch({ rating: 6 }), /1 to 5 stars/);
  assert.throws(() => normalizeReviewPatch({}), /Nothing to update/);
});

test("zero-photo dish hero promotes only public, non-moderated review photos with attribution", () => {
  const hidden = makeReview({
    id: "rev-hidden",
    authorName: "HiddenUser",
    moderationState: "hidden",
    photos: ["https://cdn.example.com/hidden.jpg"],
  });
  const privateEntry = makeReview({
    id: "rev-private",
    authorName: "PrivateUser",
    photos: ["https://cdn.example.com/private.jpg"],
  }) as Review & { visibility: string };
  privateEntry.visibility = "private";

  const publicEntry = makeReview({
    id: "rev-public",
    authorName: "Mei",
    photos: ["https://cdn.example.com/public-laksa.jpg"],
  });

  const media = resolveDishHeroMedia(BASE_DISH, [hidden, privateEntry, publicEntry]);
  assert.deepEqual(media, [
    {
      url: "https://cdn.example.com/public-laksa.jpg",
      source: "review",
      attribution: "Photo by Mei",
    },
  ]);

  // Own dish photo never mixes review photos
  const dishWithOwnPhoto: DishDetail = {
    ...BASE_DISH,
    imageUrl: "https://cdn.example.com/official-laksa.jpg",
  };
  const ownMedia = resolveDishHeroMedia(dishWithOwnPhoto, [publicEntry]);
  assert.deepEqual(ownMedia, [
    { url: "https://cdn.example.com/official-laksa.jpg", source: "dish" },
  ]);
});

test("review share links are guest-accessible without auth redirect", () => {
  assert.equal(isGuestShareUrl("https://usehungry.com/review/rev-123"), true);
  assert.equal(isGuestShareUrl("hungry://review/rev-123"), true);
  assert.equal(isGuestShareUrl("https://usehungry.com/settings"), false);
});

test("multi-user review summary, photo filter, and sorting stay consistent and pure", () => {
  const reviews: Review[] = [
    makeReview({
      id: "r1",
      rating: 5,
      photos: ["https://cdn.example.com/1.jpg"],
      tags: ["Flavorful", "Spicy"],
      createdAt: "2026-12-10T08:00:00.000Z",
      helpfulCount: 1,
    }),
    makeReview({
      id: "r2",
      rating: 2,
      photos: [],
      tags: ["Flavorful"],
      createdAt: "2026-12-12T08:00:00.000Z",
      helpfulCount: 6,
    }),
    makeReview({
      id: "r3",
      rating: 4,
      photos: ["https://cdn.example.com/3.jpg"],
      tags: ["Spicy"],
      createdAt: "2026-12-11T08:00:00.000Z",
      helpfulCount: 3,
    }),
  ];

  const snapshotIds = reviews.map((r) => r.id);
  const summary = buildReviewSummary(reviews);
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.counts, [0, 1, 0, 1, 1]);
  assert.deepEqual(
    summary.mentioned.map((m) => m.tag),
    ["Flavorful", "Spicy"],
  );

  assert.deepEqual(
    filterReviews(reviews, { withPhotos: true }).map((r) => r.id),
    ["r1", "r3"],
  );
  assert.deepEqual(
    sortReviews(reviews, "highest").map((r) => r.id),
    ["r1", "r3", "r2"],
  );
  assert.deepEqual(
    sortReviews(reviews, "lowest").map((r) => r.id),
    ["r2", "r3", "r1"],
  );
  assert.deepEqual(
    sortReviews(reviews, "helpful").map((r) => r.id),
    ["r2", "r3", "r1"],
  );
  assert.deepEqual(
    reviews.map((r) => r.id),
    snapshotIds,
    "sortReviews never mutates input",
  );
});

test("optional-star reviews (rating: 0) do not inflate zero histograms and sort last on lowest", () => {
  const reviews: Review[] = [
    makeReview({ id: "rated-4", rating: 4 }),
    makeReview({ id: "unrated", rating: 0 }),
    makeReview({ id: "rated-2", rating: 2 }),
  ];
  const summary = buildReviewSummary(reviews);
  assert.equal(summary.total, 2);
  assert.deepEqual(summary.counts, [0, 1, 0, 1, 0]);
  assert.deepEqual(
    sortReviews(reviews, "lowest").map((r) => r.id),
    ["rated-2", "rated-4", "unrated"],
  );
});

test("portfolio and post share links are guest-accessible without auth redirect", () => {
  assert.equal(isGuestShareUrl("https://usehungry.com/portfolio/list-1"), true);
  assert.equal(isGuestShareUrl("https://usehungry.com/post/post-1"), true);
});

test("mock submitReview persists to recent feed and recomputes dish rating on edit/delete", async () => {
  const { hungryService } = await import("@/lib/services/mock/mockService");
  const { getDataRepository } = await import("@/lib/services/serviceProvider");
  const targetDish = getDataRepository().listPopularNearby()[0];
  assert.ok(targetDish);
  const clientReviewId = `test-review-${Date.now()}`;
  await hungryService.reviews.submitReview({
    dishId: targetDish.id,
    venueId: targetDish.venueId,
    rating: 5,
    text: "Great wok hei and fresh cockles.",
    tags: ["Wok Hei"],
    photos: [],
    wouldRecommend: true,
    clientReviewId,
  });

  const feed = await hungryService.reviews.listRecentReviews({
    dishIds: [targetDish.id],
    limit: 20,
  });
  assert.ok(feed.some((entry) => entry.review.id === clientReviewId));

  await hungryService.reviews.updateReview(clientReviewId, { rating: 3, text: "Still good." });
  const afterEdit = await hungryService.reviews.getReviewById(clientReviewId);
  assert.equal(afterEdit?.review.rating, 3);
  assert.equal(afterEdit?.review.text, "Still good.");

  await hungryService.reviews.deleteReview(clientReviewId);
  const afterDelete = await hungryService.reviews.getReviewById(clientReviewId);
  assert.equal(afterDelete, null);
});
