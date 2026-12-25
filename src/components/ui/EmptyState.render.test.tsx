// The shared "nothing here" block: its symbol, its heading and its one button.
// Run with `node scripts/test-render.mjs src/components/ui/EmptyState.render.test.tsx`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { EmptyState } from "@/components/ui";

afterEach(cleanup);

// Icons are stubbed in render tests; every drawn one leaves a marker.
const symbols = () => document.body.querySelectorAll('[data-stub^="lucide-react-native."]').length;

test("each kind draws a symbol; with neither icon nor kind there is none", async () => {
  const bare = await render(createElement(EmptyState, { title: "Nothing yet" }));
  assert.equal(symbols(), 0, "never a stray info mark");
  assert.ok(bare.findByText("Nothing yet"));
  await cleanup();
  for (const kind of ["error", "offline", "search"] as const) {
    await render(createElement(EmptyState, { title: "Nothing", kind }));
    assert.equal(symbols(), 1, kind);
    await cleanup();
  }
});

test("the title is a heading and the button works", async () => {
  let presses = 0;
  const view = await render(
    createElement(EmptyState, {
      title: "Couldn't load reviews",
      kind: "error",
      ctaLabel: "Try again",
      onPress: () => {
        presses += 1;
      },
    }),
  );
  assert.equal(
    document.body.querySelector("h1,h2,h3,[role=heading]")?.textContent,
    "Couldn't load reviews",
  );
  await view.press(view.findByText("Try again"));
  assert.equal(presses, 1);
});
