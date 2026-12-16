import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { SINGAPORE_NOODLE_COLLECTION_01_META } from "../munchyCostumeMeta";

const mascot = readFileSync("src/features/paywall/MunchyMascot.tsx", "utf8");
const costumes = readFileSync("src/features/paywall/munchyCostumes.ts", "utf8");

test("Munchy falls back to the bundled still instead of spinning when Rive fails", () => {
  assert.match(
    mascot,
    /DEFAULT_MUNCHY_STILL =\s+require\("\.\.\/\.\.\/\.\.\/assets\/rive\/munchy_reference_happy\.webp"\)/,
  );
  assert.match(mascot, /fallbackImage \?\? DEFAULT_MUNCHY_STILL/);
  assert.match(mascot, /reportError\(error, \{ area: "munchy_rive_load" \}\)/);
  assert.doesNotMatch(mascot, /ActivityIndicator|#FF8A2B/);
});

test("a decorative Munchy is an image, not a button", () => {
  assert.match(mascot, /if \(!interactive\) \{[\s\S]{0,200}accessibilityRole="image"/);
});

test("a costume swap keeps the previous Munchy until the new file loads", () => {
  assert.match(mascot, /RiveMunchySwitcher/);
  assert.match(mascot, /onSettled=\{settlePending\}/);
});

test("costume names and match tokens come from one source", () => {
  assert.match(costumes, /SINGAPORE_NOODLE_COLLECTION_01_META\.map/);
  assert.doesNotMatch(costumes, /matchTokens: \[/);
  assert.equal(SINGAPORE_NOODLE_COLLECTION_01_META.length, 12);
});
