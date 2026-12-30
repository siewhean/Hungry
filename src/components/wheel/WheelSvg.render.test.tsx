// The wheel drawing: labels never upside down, in the app font, and neighbouring slices differ.
// Run with `node scripts/test-render.mjs src/components/wheel/WheelSvg.render.test.tsx`.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test, { afterEach } from "node:test";
import { createElement } from "react";

import {
  getWheelSliceColors,
  WheelSvg,
  wheelLabelRotation,
  wrapWheelLabel,
} from "@/components/wheel/WheelSvg";
import { colors } from "@/theme/tokens";
import { cleanup, render } from "@/test/render";
import type { WheelEntry } from "@/types/domain";

afterEach(cleanup);

const entry = (index: number, label: string): WheelEntry => ({
  id: `e${index}`,
  partyId: "p",
  addedByMemberId: "m",
  venueId: `v${index}`,
  buildingId: "b",
  label,
  imageUrl: "",
  isEliminated: false,
  position: index,
  addedAt: new Date().toISOString(),
});

test("MD-W5 no label is turned upside down, whichever slice it is on", () => {
  for (let mid = 5; mid < 360; mid += 5) {
    const angle = ((wheelLabelRotation(mid) % 360) + 360) % 360;
    assert.ok(angle <= 90 || angle >= 270, `slice at ${mid} degrees reads at ${angle}`);
  }
});

test("MD-W5 neighbouring slices never share a colour, including the last and the first", () => {
  const palette = colors.light;
  for (const count of [2, 3, 4, 5, 7, 8, 11, 12]) {
    for (let index = 0; index < count; index += 1) {
      const next = (index + 1) % count;
      assert.notEqual(
        getWheelSliceColors(palette, index, count).fill,
        getWheelSliceColors(palette, next, count).fill,
        `${count} slices: ${index} and ${next}`,
      );
    }
  }
});

test("MD-W5 a long name runs over two lines, so a typical name is shown whole", async () => {
  const labels = ["Ah Tai", "Hill Street Tai Hwa Pork Noodle", "Mei", "Tian Tian Hainanese"];
  const view = await render(
    createElement(WheelSvg as never, { entries: labels.map((label, i) => entry(i, label)) }),
  );
  const texts = Array.from(
    view.container.querySelectorAll('[data-stub="react-native-svg.Text"]'),
  ).map((node) => node.textContent);
  assert.deepEqual(texts, [
    "Ah Tai",
    "Hill Street…",
    "Hwa Pork Noo…",
    "Mei",
    "Tian Tian",
    "Hainanese",
  ]);
});

test("a name is split where its two lines are closest in length, and only cut when it must be", () => {
  assert.deepEqual(wrapWheelLabel("Mei", 12), ["Mei"]);
  assert.deepEqual(wrapWheelLabel("328 Katong Laksa", 12), ["328 Katong", "Laksa"]);
  assert.deepEqual(wrapWheelLabel("Satay Street Classics", 14), ["Satay Street", "Classics"]);
  assert.deepEqual(wrapWheelLabel("Supercalifragilistic", 10), ["Supercali…"]);
});

function contrastRatio(foreground: string, background: string): number {
  const [light, dark] = [foreground, background]
    .map((color) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const value = Number.parseInt(color.slice(at, at + 2), 16) / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

test("text reads on every slice colour in light and dark (4.5:1)", () => {
  for (const mode of ["light", "dark"] as const) {
    for (let index = 0; index < 3; index += 1) {
      const { fill, text } = getWheelSliceColors(colors[mode], index, 6);
      assert.ok(contrastRatio(text, fill) >= 4.5, `${mode} slice ${index}`);
    }
  }
});

test("MD-W5 labels are set in the app font, not the browser's serif", () => {
  // react-native-svg is stubbed in render tests, which drops props, so read the source.
  const source = readFileSync(
    path.join(process.cwd(), "src/components/wheel/WheelSvg.tsx"),
    "utf8",
  );
  assert.match(source, /fontFamily=\{typography\.bodySmallBold\.fontFamily\}/);
});
