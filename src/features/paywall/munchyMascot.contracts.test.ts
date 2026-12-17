import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import { MASCOT_NAME } from "@/features/onboarding/mascot";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("Munchy mascot contracts: standardized name, single animation owner, navy shadow, dismissable unlock modal", () => {
  assert.equal(MASCOT_NAME, "Munchy");

  const mascot = read("src/features/paywall/MunchyMascot.tsx");
  assert.match(mascot, /riveOwnsIdle/);
  assert.match(mascot, /backgroundColor: palette\.navy/);
  assert.doesNotMatch(mascot, /scale: 1\.48/);
  assert.match(mascot, /useOptionalNavFocus/);
  assert.match(mascot, /RadialGradient/);

  const unlockModal = read("src/components/mascot/CostumeUnlockModal.tsx");
  assert.match(unlockModal, /costume-unlock-dismiss/);
});
