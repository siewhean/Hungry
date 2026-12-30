// Photos appear without a fade when the diner asked for less motion (useImageFadeOff).
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { useImageFadeOff } from "@/hooks/useImageFadeOff";
import { useUIStore } from "@/store/useUIStore";

const before = useUIStore.getState().reducedMotionEnabled;
afterEach(async () => {
  await cleanup();
  useUIStore.setState({ reducedMotionEnabled: before });
});

function Probe() {
  return createElement("span", null, useImageFadeOff() ? "no fade" : "fade");
}

test("photos fade in by default and do not under Hungry's Reduce Motion switch", async () => {
  useUIStore.setState({ reducedMotionEnabled: false });
  const usual = await render(createElement(Probe));
  assert.match(usual.text(), /^fade$/);
  await cleanup();

  useUIStore.setState({ reducedMotionEnabled: true });
  const reduced = await render(createElement(Probe));
  assert.match(reduced.text(), /^no fade$/);
});
