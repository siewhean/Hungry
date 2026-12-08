import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import {
  clearCachedReads,
  forgetCachedRead,
  peekCachedRead,
  READ_CACHE_MAX_AGE_MS,
  READ_CACHE_MAX_ENTRIES,
  readCacheKey,
  rememberCachedRead,
  useReadCacheStore,
} from "./useReadCacheStore";

beforeEach(() => clearCachedReads());

test("a remembered answer is read back with the time it was stored", () => {
  const before = Date.now();
  rememberCachedRead("a:reviews", { rows: [1, 2] });
  const read = peekCachedRead<{ rows: number[] }>("a:reviews");
  assert.deepEqual(read?.value, { rows: [1, 2] });
  assert.ok((read?.at ?? 0) >= before);
});

test("keys name the account so one account never reads another's answers", () => {
  rememberCachedRead(readCacheKey("user-a", "own-reviews"), ["a"]);
  assert.equal(peekCachedRead(readCacheKey("user-b", "own-reviews")), undefined);
  assert.equal(readCacheKey(null, "x"), "guest:x");
});

test("an answer older than the maximum age is not returned", () => {
  useReadCacheStore.getState().remember("k", 1, 1_000);
  assert.equal(peekCachedRead("k", 1_000 + READ_CACHE_MAX_AGE_MS - 1)?.value, 1);
  assert.equal(peekCachedRead("k", 1_000 + READ_CACHE_MAX_AGE_MS), undefined);
});

test("only the newest entries are kept past the cap", () => {
  for (let index = 0; index < READ_CACHE_MAX_ENTRIES + 5; index += 1) {
    useReadCacheStore.getState().remember(`k${index}`, index, 1_000 + index);
  }
  const keys = Object.keys(useReadCacheStore.getState().entries);
  assert.equal(keys.length, READ_CACHE_MAX_ENTRIES);
  assert.equal(peekCachedRead("k0", 2_000), undefined);
  assert.equal(
    peekCachedRead(`k${READ_CACHE_MAX_ENTRIES + 4}`, 2_000)?.value,
    READ_CACHE_MAX_ENTRIES + 4,
  );
});

test("forget drops one key and clear drops all (sign-out)", () => {
  rememberCachedRead("one", 1);
  rememberCachedRead("two", 2);
  forgetCachedRead("one");
  assert.equal(peekCachedRead("one"), undefined);
  assert.equal(peekCachedRead("two")?.value, 2);
  clearCachedReads();
  assert.equal(peekCachedRead("two"), undefined);
});
