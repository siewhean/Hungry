import assert from "node:assert/strict";
import test from "node:test";

import { getDataRepository } from "@/lib/services/serviceProvider";
import { useStallInteractionStore } from "./useStallInteractionStore";

test("useStallInteractionStore applies remote updates and rolls back on repository error", async () => {
  const repo = getDataRepository() as unknown as {
    upsertStallInteraction?: (
      userId: string,
      stallId: string,
      patch: Record<string, unknown>,
    ) => Promise<unknown>;
  };
  const original = repo.upsertStallInteraction;

  try {
    useStallInteractionStore.setState({ interactions: {} });
    repo.upsertStallInteraction = async (userId, stallId, patch) => ({
      userId,
      stallId,
      isSaved: Boolean(patch.isSaved),
      isTried: Boolean(patch.isTried),
      isReviewed: false,
      savedAt: "2026-12-24T00:00:00.000Z",
    });
    await useStallInteractionStore.getState().toggleSaved("user-1", "stall-remote");
    assert.equal(useStallInteractionStore.getState().interactions["stall-remote"]?.isSaved, true);
    await useStallInteractionStore.getState().markTried("user-1", "stall-remote");
    assert.equal(useStallInteractionStore.getState().interactions["stall-remote"]?.isTried, true);

    repo.upsertStallInteraction = async () => {
      throw new Error("upsert failed");
    };
    await assert.rejects(
      () => useStallInteractionStore.getState().toggleSaved("user-1", "stall-rollback"),
      /upsert failed/,
    );
    assert.equal(useStallInteractionStore.getState().interactions["stall-rollback"], undefined);

    await assert.rejects(
      () => useStallInteractionStore.getState().markTried("user-1", "stall-rollback"),
      /upsert failed/,
    );
    assert.equal(useStallInteractionStore.getState().interactions["stall-rollback"], undefined);
  } finally {
    repo.upsertStallInteraction = original;
    useStallInteractionStore.setState({ interactions: {} });
  }
});
