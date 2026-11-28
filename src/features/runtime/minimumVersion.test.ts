import assert from "node:assert/strict";
import test from "node:test";
import { isOlderAppVersion } from "./minimumVersion";

test("compares numeric components and does not block on invalid policy", () => {
  assert.equal(isOlderAppVersion("1.9.0", "1.10"), true);
  assert.equal(isOlderAppVersion("1.10.1", "1.10"), false);
  assert.equal(isOlderAppVersion("1.10", "1.10.0"), false);
  assert.equal(isOlderAppVersion("1.0.0", "unknown"), false);
});
