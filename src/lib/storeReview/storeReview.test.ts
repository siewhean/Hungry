import assert from "node:assert/strict";
import test from "node:test";
import { createStoreReviewRecorder } from "./storeReview";

test("invokes the native review request once after three distinct confirmed dishes", async () => {
  let stored: string | null = null;
  let requests = 0;
  const create = () =>
    createStoreReviewRecorder({
      read: async () => stored,
      write: async (value) => {
        stored = value;
      },
      loadNativeReview: () => ({
        isAvailableAsync: async () => true,
        requestReview: async () => {
          requests += 1;
        },
      }),
      canPresent: () => true,
      onError: (error) => {
        throw error;
      },
    });
  const record = create();
  const stillOwner = () => true;
  await record("diner", "dish-1", stillOwner);
  await record("diner", "dish-1", stillOwner);
  await record("diner", "dish-2", stillOwner);
  await record("different-diner", "dish-3", stillOwner);
  assert.equal(requests, 0);
  await Promise.all([record("diner", "dish-3", stillOwner), record("diner", "dish-4", stillOwner)]);
  assert.equal(requests, 1);
  await create()("diner", "dish-5", stillOwner);
  assert.equal(requests, 1);
});

test("waits for a native review API and keeps the request scoped to the current account", async () => {
  let stored: string | null = null;
  let canPresent = false;
  let available = false;
  let requests = 0;
  const record = createStoreReviewRecorder({
    read: async () => stored,
    write: async (value) => {
      stored = value;
    },
    loadNativeReview: () => ({
      isAvailableAsync: async () => available,
      requestReview: async () => {
        requests += 1;
      },
    }),
    canPresent: () => canPresent,
    onError: (error) => {
      throw error;
    },
  });
  const stillOwner = () => true;
  await record("diner", "dish-1", stillOwner);
  await record("diner", "dish-2", stillOwner);
  await record("diner", "dish-3", stillOwner);
  canPresent = true;
  await record("diner", "dish-3", stillOwner);
  assert.equal(requests, 0);
  available = true;
  await record("diner", "dish-3", () => false);
  assert.equal(requests, 0);
  await record("diner", "dish-3", stillOwner);
  assert.equal(requests, 1);
});
