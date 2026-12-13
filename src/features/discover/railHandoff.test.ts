import assert from "node:assert/strict";
import test from "node:test";

import {
  clearRailHandoffs,
  getRailHandoff,
  saveRailHandoff,
} from "@/features/discover/railHandoff";

test("railHandoff stores snapshots and evicts oldest beyond capacity", () => {
  clearRailHandoffs();
  const keys: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    keys.push(
      saveRailHandoff({
        collection: "quickBites",
        seedBites: [],
        reasons: new Map(),
        sessionSeed: i + 1,
        endlessRequest: null,
      }),
    );
  }

  assert.equal(getRailHandoff(keys[0]), undefined);
  assert.equal(getRailHandoff(keys[1]), undefined);
  assert.equal(getRailHandoff(keys[9])?.sessionSeed, 10);
});
