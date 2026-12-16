import assert from "node:assert/strict";
import test from "node:test";

import { colors } from "@/theme/tokens";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((index) => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

test("H2: the solid halal tag's label reads at 4.5:1 or more in both themes", () => {
  for (const mode of ["light", "dark"] as const) {
    const ratio = contrast(colors[mode].textOnHalal, colors[mode].halalFill);
    assert.ok(ratio >= 4.5, `${mode} halal tag is ${ratio.toFixed(2)}:1`);
  }
});
