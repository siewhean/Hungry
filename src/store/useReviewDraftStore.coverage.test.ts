import assert from "node:assert/strict";
import test from "node:test";

import { useReviewDraftStore } from "./useReviewDraftStore";

test("useReviewDraftStore updates rating, tags, recommend, text, photos, and dish switches", () => {
  useReviewDraftStore.getState().resetDraft();
  useReviewDraftStore.getState().selectDish("v1", "d1");
  useReviewDraftStore.getState().selectDish("v1", "d1");
  useReviewDraftStore.getState().setRating(5);
  useReviewDraftStore.getState().setRecommend(true);
  useReviewDraftStore.getState().setText("Great wok hei and generous prawns.");

  for (let i = 0; i < 12; i += 1) {
    useReviewDraftStore.getState().toggleTag(`tag-${i}`);
  }
  const tagCount = useReviewDraftStore.getState().draft.selectedTags.length;
  assert.ok(tagCount > 0 && tagCount < 12);
  useReviewDraftStore.getState().toggleTag("tag-0");
  assert.equal(useReviewDraftStore.getState().draft.selectedTags.length, tagCount - 1);

  for (let i = 0; i < 12; i += 1) {
    useReviewDraftStore.getState().addPhoto(`file:///p${i}.jpg`);
  }
  const photoCount = useReviewDraftStore.getState().draft.photos.length;
  assert.ok(photoCount > 0 && photoCount < 12);
  useReviewDraftStore.getState().removePhoto("file:///p0.jpg");
  assert.equal(useReviewDraftStore.getState().draft.photos.length, photoCount - 1);

  // Switching to another dish starts a fresh draft for the new dish.
  useReviewDraftStore.getState().selectDish("v1", "d2");
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, "d2");
  assert.equal(useReviewDraftStore.getState().draft.rating, 0);

  useReviewDraftStore.getState().resetDraft();
});
