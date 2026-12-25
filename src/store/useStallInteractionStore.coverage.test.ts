import assert from "node:assert/strict";
import test from "node:test";

import { getDataRepository } from "@/lib/services/serviceProvider";
import { useStallInteractionStore } from "./useStallInteractionStore";

test("useStallInteractionStore covers selectors, remote updates, markReviewed, and rollbacks", async () => {
  const repo = getDataRepository() as unknown as {
    upsertStallInteraction?: (
      userId: string,
      stallId: string,
      patch: Record<string, unknown>,
    ) => Promise<unknown>;
  };
  const original = repo.upsertStallInteraction;

  try {
    useStallInteractionStore.getState()._reset();
    repo.upsertStallInteraction = async (userId, stallId, patch) => ({
      userId,
      stallId,
      isSaved: Boolean(patch.isSaved),
      isTried: Boolean(patch.isTried),
      isReviewed: Boolean(patch.isReviewed),
      savedAt: "2026-12-24T00:00:00.000Z",
    });

    await useStallInteractionStore.getState().toggleSaved("user-1", "stall-remote");
    assert.deepEqual(useStallInteractionStore.getState().getSavedStallIds(), ["stall-remote"]);
    await useStallInteractionStore.getState().markTried("user-1", "stall-remote");
    assert.deepEqual(useStallInteractionStore.getState().getTriedStallIds(), ["stall-remote"]);
    await useStallInteractionStore.getState().markReviewed("user-1", "stall-remote");
    assert.equal(
      useStallInteractionStore.getState().getInteraction("stall-remote")?.isReviewed,
      true,
    );

    repo.upsertStallInteraction = async () => {
      throw new Error("upsert failed");
    };
    // Rollback restores existing previous entry when present, or deletes when absent.
    await assert.rejects(
      () => useStallInteractionStore.getState().toggleSaved("user-1", "stall-remote"),
      /upsert failed/,
    );
    await assert.rejects(
      () => useStallInteractionStore.getState().toggleSaved("user-1", "stall-rollback"),
      /upsert failed/,
    );
    assert.equal(useStallInteractionStore.getState().getInteraction("stall-rollback"), null);

    await assert.rejects(
      () => useStallInteractionStore.getState().markTried("user-1", "stall-rollback"),
      /upsert failed/,
    );
    assert.equal(useStallInteractionStore.getState().getInteraction("stall-rollback"), null);
  } finally {
    repo.upsertStallInteraction = original;
    useStallInteractionStore.getState()._reset();
  }
});
