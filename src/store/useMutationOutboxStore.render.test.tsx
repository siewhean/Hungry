import assert from "node:assert/strict";
import test from "node:test";
import { overlayPendingDishMembership, useMutationOutboxStore } from "./useMutationOutboxStore";

test("a late acknowledgement cannot erase a newer intent or cross to another account", () => {
  const store = useMutationOutboxStore.getState();
  store.clear();
  const save = store.enqueue("diner-one", "save", "dish-a", true);
  const remove = store.enqueue("diner-one", "save", "dish-a", false);
  store.acknowledge(save.operationId);
  assert.ok(remove.occurredAt > save.occurredAt);
  assert.deepEqual(overlayPendingDishMembership("diner-one", "save", ["dish-a", "dish-b"]), [
    "dish-b",
  ]);
  assert.deepEqual(overlayPendingDishMembership("diner-two", "save", ["dish-a"]), ["dish-a"]);
  store.enqueue("diner-two", "tried", "dish-c", true);
  assert.ok(
    useMutationOutboxStore.getState().operations.every((entry) => entry.ownerId === "diner-two"),
  );
  store.clear();
  assert.deepEqual(useMutationOutboxStore.getState().operations, []);
});
