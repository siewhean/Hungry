import assert from "node:assert/strict";
import test from "node:test";

import { useReviewDraftStore } from "./useReviewDraftStore";

test("useReviewDraftStore covers all draft actions, feltTaste, media, and v1 migration", () => {
  useReviewDraftStore.getState().resetDraft();
  const id1 = useReviewDraftStore.getState().ensurePendingReviewId();
  const id2 = useReviewDraftStore.getState().ensurePendingReviewId();
  assert.equal(id1, id2);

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
  useReviewDraftStore.getState().setCoverPhoto("file:///p1.jpg");
  useReviewDraftStore.getState().removePhoto("file:///p0.jpg");
  assert.equal(useReviewDraftStore.getState().draft.photos.length, photoCount - 1);

  useReviewDraftStore.getState().setFeltTaste("d1", "spicy", 4);
  useReviewDraftStore.getState().setFeltTaste("d1", "spicy", undefined);
  useReviewDraftStore.getState().clearFeltTaste();
  useReviewDraftStore.getState().setSubmitting(true);
  useReviewDraftStore.getState().setVideoUri("file:///v.mp4");
  useReviewDraftStore.getState().setMusicId("track-1");

  const migrated = useReviewDraftStore.persist
    .getOptions()
    .migrate?.({ draft: { recommend: false } }, 1) as { draft?: { recommend: boolean | null } };
  assert.equal(migrated?.draft?.recommend, null);

  useReviewDraftStore.getState().selectDish("v1", "d2");
  assert.equal(useReviewDraftStore.getState().draft.selectedDishId, "d2");
  assert.equal(useReviewDraftStore.getState().draft.rating, 0);

  useReviewDraftStore.getState().resetDraft();
});
