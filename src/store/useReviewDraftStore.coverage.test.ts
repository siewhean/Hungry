import assert from "node:assert/strict";
import test from "node:test";

import { useReviewDraftStore } from "./useReviewDraftStore";

test("useReviewDraftStore updates rating, tags, recommend, text, and photos", () => {
  useReviewDraftStore.getState().resetDraft();
  useReviewDraftStore.getState().setRating(5);
  useReviewDraftStore.getState().setRecommend(true);
  useReviewDraftStore.getState().setText("Great wok hei and generous prawns.");
  useReviewDraftStore.getState().toggleTag("spicy");
  useReviewDraftStore.getState().toggleTag("spicy");
  useReviewDraftStore.getState().toggleTag("rich");

  useReviewDraftStore.getState().addPhoto("file:///p1.jpg");
  useReviewDraftStore.getState().addPhoto("file:///p1.jpg");
  useReviewDraftStore.getState().removePhoto("file:///p1.jpg");

  const { draft } = useReviewDraftStore.getState();
  assert.equal(draft.rating, 5);
  assert.equal(draft.recommend, true);
  assert.deepEqual(draft.selectedTags, ["rich"]);
  assert.deepEqual(draft.photos, []);

  useReviewDraftStore.getState().resetDraft();
});
