import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import { MASCOT_NAME } from "@/features/onboarding/mascot";

function read(path: string) {
  return readFileSync(resolve(process.cwd(), path), "utf8");
}

test("Mascot contracts: Bao name, Bao Rive artboard/triggers, bundled assets, and legacy Munchy guards", () => {
  assert.equal(MASCOT_NAME, "Bao");

  const bao = read("src/components/mascot/BaoMascot.tsx");
  assert.match(bao, /artboardName="Bao"/);
  assert.match(bao, /stateMachineName=\{motion \?\? "MunchyStateMachine"\}/);
  assert.match(bao, /useViewModelInstance/);
  assert.match(bao, /"onTap"/);
  assert.match(bao, /"onEquip"/);
  assert.match(bao, /useOptionalNavFocus/);

  for (const look of ["classic", "burger", "sushi", "dumpling", "taco"]) {
    assert.ok(
      existsSync(resolve(process.cwd(), `assets/rive/bao/bao-${look}.riv`)),
      `Missing bundled .riv for ${look}`,
    );
    assert.ok(
      existsSync(resolve(process.cwd(), `assets/rive/bao/bao-${look}.png`)),
      `Missing bundled .png for ${look}`,
    );
  }

  const mascot = read("src/features/paywall/MunchyMascot.tsx");
  assert.match(mascot, /riveOwnsIdle/);
  assert.match(mascot, /backgroundColor: palette\.navy/);
  assert.doesNotMatch(mascot, /scale: 1\.48/);
  assert.match(mascot, /useOptionalNavFocus/);
  assert.match(mascot, /RadialGradient/);

  const unlockModal = read("src/components/mascot/CostumeUnlockModal.tsx");
  assert.match(unlockModal, /costume-unlock-dismiss/);
});
