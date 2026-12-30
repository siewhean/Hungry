import assert from "node:assert/strict";
import test from "node:test";

import type { Bite } from "@/lib/services/types";
import { biteToStallPost, stallPostToBite } from "./postTransforms";

const bite: Bite = {
  id: "p1",
  authorId: "u1",
  authorName: "Mei",
  dishId: "d1",
  dishName: "Laksa",
  venueId: "v1",
  venueName: "Ah Seng",
  unitNumber: "#01-10",
  buildingId: "b1",
  buildingName: "Maxwell",
  photoUrl: "photo.jpg",
  caption: "Rich broth",
  tasteStamp: { sweet: 0, spicy: 3, sour: 0, salty: 1, rich: 4, aromatic: 2 },
  cravingCount: 4,
  savedCount: 2,
  rating: 5,
  price: 6,
  createdAt: "2026-12-01T00:00:00.000Z",
  expiresAt: "2026-12-08T00:00:00.000Z",
};

test("a post without an avatar shows initials, and its one photo is its media", () => {
  const post = biteToStallPost(bite);
  assert.equal(post.authorAvatarUrl, "");
  assert.deepEqual(post.mediaUrls, ["photo.jpg"]);
  assert.equal(post.mediaType, "photo");
  assert.equal(post.visibility, "public");
  assert.equal(post.authorLocation, "Ah Seng");
  assert.equal(post.tags, undefined);
  assert.equal(post.commentCount, 0);
});

test("Only me stays private, and what the composer passes wins over the saved values", () => {
  const post = biteToStallPost(
    {
      ...bite,
      visibility: "private",
      mediaUrls: ["a.jpg", "b.jpg"],
      tags: ["Rich"],
      venueName: "",
    },
    { authorAvatarUrl: "me.jpg", tags: ["Spicy"], mediaType: "video" },
  );
  assert.equal(post.visibility, "private");
  assert.deepEqual(post.mediaUrls, ["a.jpg", "b.jpg"]);
  assert.deepEqual(post.tags, ["Spicy"]);
  assert.equal(post.mediaType, "video");
  assert.equal(post.authorAvatarUrl, "me.jpg");
  // No stall name: the place stands in for it.
  assert.equal(post.authorLocation, "Maxwell");
  assert.equal(post.venueName, undefined);
  assert.deepEqual(biteToStallPost({ ...bite, tags: ["Rich"] }).tags, ["Rich"]);
});

test("a saved post turns back into the same post", () => {
  const back = stallPostToBite(biteToStallPost(bite), { dishName: "Laksa" });
  for (const key of ["id", "authorId", "dishId", "dishName", "venueName", "unitNumber"] as const) {
    assert.equal(back[key], bite[key], key);
  }
  assert.equal(back.cravingCount, 4);
  assert.equal(back.expiresAt, bite.expiresAt);
});

test("an old post with missing details still opens", () => {
  const post = {
    ...biteToStallPost(bite),
    authorId: undefined,
    dishIds: [],
    venueName: undefined,
    venueUnitNumber: undefined,
    buildingName: undefined,
    likeCount: undefined,
    savedCount: undefined,
    createdAt: "not a date",
  } as never;
  const back = stallPostToBite(post);
  assert.equal(back.authorId, "");
  assert.equal(back.dishId, "");
  assert.equal(back.dishName, "Unknown dish");
  assert.equal(back.venueName, "Ah Seng");
  assert.equal(back.unitNumber, "");
  assert.equal(back.cravingCount, 0);
  assert.equal(back.savedCount, 0);
  assert.ok(Number.isFinite(Date.parse(back.expiresAt)));
});
