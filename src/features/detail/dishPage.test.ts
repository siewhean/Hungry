import assert from "node:assert/strict";
import test from "node:test";

import {
  buildDishHeroPhotos,
  DISH_HERO_PHOTO_LIMIT,
  isPromotablePublicReview,
  resolveDishHeroMedia,
  withoutRemovedReview,
} from "@/features/detail/dishPage";
import type { DishDetail, Review } from "@/types/domain";

const dish = (imageUrl: string, gallery: string[] = []) =>
  ({ id: "d1", imageUrl, gallery }) as unknown as DishDetail;

test("a blocked-host dish photo never reaches the hero, and nothing shows twice (DISH-5)", () => {
  assert.deepEqual(buildDishHeroPhotos(dish("https://images.unsplash.com/photo-1")), []);
  // new URL() adds the trailing slash: the raw and normalised forms used to both show.
  assert.deepEqual(buildDishHeroPhotos(dish("https://cdn.hungry.sg", ["https://cdn.hungry.sg/"])), [
    "https://cdn.hungry.sg/",
  ]);
});

test("the hero holds only the dish's own photos, up to eight (DISH-18)", () => {
  const gallery = Array.from({ length: 10 }, (_, index) => `https://cdn.hungry.sg/${index}.jpg`);
  const photos = buildDishHeroPhotos(dish("https://cdn.hungry.sg/main.jpg", gallery));
  assert.equal(photos.length, 8);
  assert.equal(photos[0], "https://cdn.hungry.sg/main.jpg");
});

test("blocking an author drops all their reviews; a report drops only that one (DISH-19)", () => {
  const reviews = [
    { id: "r1", authorId: "u-bad" },
    { id: "r2", authorId: "u-bad" },
    { id: "r3", authorId: "u-ok" },
    { id: "r4" },
  ] as Review[];
  assert.deepEqual(
    withoutRemovedReview(reviews, "r1", new Set(["u-bad"])).map((review) => review.id),
    ["r3", "r4"],
  );
  assert.deepEqual(
    withoutRemovedReview(reviews, "r3", new Set()).map((review) => review.id),
    ["r1", "r2", "r4"],
  );
});

test("PKG-1.6: merchant/operator dish photos always lead and never mix with diner review photos", () => {
  const publicReviews = [
    {
      id: "r1",
      authorName: "Mei Ling",
      photos: ["https://cdn.hungry.sg/reviews/r1.jpg"],
    },
  ] as unknown as Review[];

  const media = resolveDishHeroMedia(
    dish("https://cdn.hungry.sg/merchant/hero.1600w.jpg", [
      "https://cdn.hungry.sg/merchant/side.1600w.jpg",
    ]),
    publicReviews,
  );
  assert.deepEqual(media, [
    { url: "https://cdn.hungry.sg/merchant/hero.1600w.jpg", source: "dish" },
    { url: "https://cdn.hungry.sg/merchant/side.1600w.jpg", source: "dish" },
  ]);
});

test("PKG-1.6: zero-photo dish promotes safety-checked public review photos with attribution, excluding hidden/removed/private/blocked", () => {
  const publicReviews = [
    {
      id: "r-hidden",
      authorName: "Hidden Reviewer",
      moderationState: "hidden",
      photos: ["https://cdn.hungry.sg/reviews/hidden.jpg"],
    },
    {
      id: "r-removed",
      authorName: "Removed Reviewer",
      moderationState: "removed",
      photos: ["https://cdn.hungry.sg/reviews/removed.jpg"],
    },
    {
      id: "r-private",
      authorName: "Private Reviewer",
      visibility: "private",
      photos: ["https://cdn.hungry.sg/reviews/private.jpg"],
    },
    {
      id: "r-ok-1",
      authorName: "Mei Ling",
      photos: [
        "https://images.unsplash.com/photo-blocked",
        "https://cdn.hungry.sg/reviews/laksa-1.jpg",
        "https://cdn.hungry.sg/reviews/laksa-1.jpg",
      ],
    },
    {
      id: "r-ok-anon",
      authorName: "   ",
      photos: ["https://cdn.hungry.sg/reviews/laksa-2.jpg"],
    },
  ] as unknown as Review[];

  const media = resolveDishHeroMedia(dish("", []), publicReviews);
  assert.deepEqual(media, [
    {
      url: "https://cdn.hungry.sg/reviews/laksa-1.jpg",
      source: "review",
      attribution: "Photo by Mei Ling",
    },
    {
      url: "https://cdn.hungry.sg/reviews/laksa-2.jpg",
      source: "review",
      attribution: "Diner review photo",
    },
  ]);

  const aiMedia = resolveDishHeroMedia(
    dish("https://media.usehungry.com/catalog/dish-assets/laksa.webp", []),
    [],
  );
  assert.deepEqual(aiMedia, [
    {
      url: "https://media.usehungry.com/catalog/dish-assets/laksa.webp",
      source: "dish",
      isAiGenerated: true,
      attribution: "Illustration",
    },
  ]);

  const manyReviews = Array.from({ length: 10 }, (_, idx) => ({
    id: `rev-many-${idx}`,
    authorId: `u-${idx}`,
    authorName: `User ${idx}`,
    visibility: "public",
    moderationState: idx === 0 ? "removed" : "approved",
    photos: [`https://cdn.hungry.sg/reviews/many-${idx}.jpg`],
  })) as unknown as Review[];
  assert.equal(resolveDishHeroMedia(dish("", []), manyReviews).length, DISH_HERO_PHOTO_LIMIT);

  assert.equal(DISH_HERO_PHOTO_LIMIT, 8);
  assert.equal(isPromotablePublicReview({ moderationState: "hidden" }), false);
  assert.equal(isPromotablePublicReview({ moderationState: "removed" }), false);
  assert.equal(isPromotablePublicReview({ visibility: "private" }), false);
  assert.equal(isPromotablePublicReview({ visibility: "public" }), true);
  assert.equal(resolveDishHeroMedia(dish("https://cdn.hungry.sg/only.jpg")).length, 1);
  assert.equal(
    resolveDishHeroMedia(dish("", []), [
      { id: "no-photos", visibility: "public" } as unknown as Review,
      {
        id: "dup-blocked",
        visibility: "public",
        photos: ["https://images.unsplash.com/photo-1"],
      } as unknown as Review,
    ]).length,
    0,
  );
});

test("withoutRemovedReview excludes the reported review and blocked authors", () => {
  const reviews = [
    { id: "r1", authorId: "u1" },
    { id: "r2", authorId: "u2" },
    { id: "r3" },
  ] as unknown as Review[];

  const filtered = withoutRemovedReview(reviews, "r1", new Set(["u2"]));
  assert.deepEqual(
    filtered.map((r) => r.id),
    ["r3"],
  );
});
