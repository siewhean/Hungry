import test from "node:test";
import assert from "node:assert/strict";

import { colors } from "../../theme/tokens";
import { getBadgeToneStyles } from "./badgeTones";

test("orange tone is distinct from neutral tone", () => {
  const palette = colors.light;
  const orange = getBadgeToneStyles(palette, "orange");
  const neutral = getBadgeToneStyles(palette, "neutral");

  assert.notDeepEqual(orange, neutral);
  assert.equal(orange.bg, palette.orangeLight);
  assert.equal(orange.text, palette.orangeText);
});

test("a neutral label rests on the same grey as a chip that is off", () => {
  for (const palette of [colors.light, colors.dark]) {
    const neutral = getBadgeToneStyles(palette, "neutral");
    assert.equal(neutral.bg, palette.pillFill);
    assert.equal(neutral.text, palette.textSecondary);
  }
});

test("the resting grey shows on a card and on the page in both modes", () => {
  for (const palette of [colors.light, colors.dark]) {
    assert.notEqual(palette.pillFill, palette.surface);
    assert.notEqual(palette.pillFill, palette.bg);
  }
});
