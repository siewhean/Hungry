import assert from "node:assert/strict";
import test from "node:test";

import { useUIStore } from "./useUIStore";
import {
  classifyOutboxSyncError,
  flushMutationOutbox,
  overlayPendingDishMembership,
  useMutationOutboxStore,
} from "./useMutationOutboxStore";

test("useMutationOutboxStore enqueues, deduplicates by owner/kind/dish, acknowledges, and clears", async () => {
  useMutationOutboxStore.getState().clear();

  const first = useMutationOutboxStore.getState().enqueue("user-1", "save", "dish-1", true);
  const second = useMutationOutboxStore.getState().enqueue("user-1", "save", "dish-1", false);
  const third = useMutationOutboxStore.getState().enqueue("user-1", "tried", "dish-1", true);

  const ops = useMutationOutboxStore.getState().operations;
  assert.equal(ops.length, 2);
  assert.equal(
    ops.some((entry) => entry.operationId === first.operationId),
    false,
  );
  assert.equal(
    ops.some((entry) => entry.operationId === second.operationId && !entry.desired),
    true,
  );
  assert.equal(
    ops.some((entry) => entry.operationId === third.operationId && entry.desired),
    true,
  );

  useMutationOutboxStore.getState().acknowledge(second.operationId);
  assert.equal(useMutationOutboxStore.getState().operations.length, 1);

  useUIStore.setState({ isOffline: true });
  await flushMutationOutbox("user-1");
  useUIStore.setState({ isOffline: false });

  assert.deepEqual(overlayPendingDishMembership("user-1", "save", ["dish-0"]), ["dish-0"]);
  useMutationOutboxStore.getState().enqueue("user-1", "save", "dish-added", true);
  useMutationOutboxStore.getState().enqueue("user-1", "save", "dish-0", false);
  assert.deepEqual(overlayPendingDishMembership("user-1", "save", ["dish-0"]), ["dish-added"]);
  assert.deepEqual(overlayPendingDishMembership("other-user", "save", ["dish-0"]), ["dish-0"]);

  useMutationOutboxStore.getState().clear();
  assert.equal(useMutationOutboxStore.getState().operations.length, 0);

  assert.equal(classifyOutboxSyncError({ code: "23503" }), "drop");
  assert.equal(classifyOutboxSyncError(new Error("Network request failed")), "retry_silent");
  assert.equal(classifyOutboxSyncError(new Error("Unexpected server error")), "retry_warn");
});
