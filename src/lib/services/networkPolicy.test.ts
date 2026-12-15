import assert from "node:assert/strict";
import test from "node:test";
import { RequestTimeoutError, withNetworkTimeout } from "./networkPolicy";

test("a stalled catalogue request aborts and a fresh retry can finish", async () => {
  let aborted = false;
  await assert.rejects(
    withNetworkTimeout((signal) => {
      signal.addEventListener("abort", () => {
        aborted = true;
      });
      return new Promise<never>(() => {});
    }, 5),
    RequestTimeoutError,
  );
  assert.equal(aborted, true);
  const next = await withNetworkTimeout(async (signal) => signal, 1000);
  assert.equal(next.aborted, false);
});

test("a rejected catalogue request preserves the underlying error", async () => {
  const failure = new Error("unavailable");
  await assert.rejects(
    withNetworkTimeout(async () => {
      throw failure;
    }, 1000),
    failure,
  );
});
