import assert from "node:assert/strict";
import test from "node:test";

import { getDataRepository } from "@/lib/services/serviceProvider";
import { useStallInteractionStore } from "./useStallInteractionStore";

test("useStallInteractionStore rolls back optimistic save and tried updates on repository error", async () => {
  const repo = getDataRepository() as unknown as {
    upsertStallInteraction?: (
      userId: string,
      stallId: string,
      patch: Record<string, unknown>,
    ) => Promise<unknown>;
  };
  const original = repo.upsertStallInteraction;
  repo.upsertStallInteraction = async () => {
    throw new Error("upsert failed");
  };

  try {
    useStallInteractionStore.setState({ interactions: {} });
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
