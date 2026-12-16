// EmptyState's call to action, including an inline retry that keeps its own busy state.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import { act, createElement } from "react";
import test, { afterEach } from "node:test";

import { EmptyState } from "@/components/ui/EmptyState";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

test("an inline retry is busy until it settles and ignores a second press meanwhile", async () => {
  let calls = 0;
  let finish: () => void = () => undefined;
  const view = await render(
    createElement(EmptyState, {
      title: "Couldn't load dishes",
      ctaLabel: "Try again",
      onRetry: () =>
        new Promise<void>((resolve) => {
          calls += 1;
          finish = resolve;
        }),
    }),
  );
  const button = () => view.findByLabel("Try again");
  // A busy Button is disabled and shows a spinner (role progressbar).
  const isBusy = () =>
    button()?.getAttribute("aria-disabled") === "true" &&
    Boolean(button()?.querySelector('[role="progressbar"]'));
  await view.press(button());
  assert.ok(isBusy());
  await view.press(button());
  assert.equal(calls, 1, "a press while busy starts nothing");
  await act(async () => finish());
  assert.ok(!isBusy());
});

test("ctaLoading shows the button busy, and a plain onPress still works", async () => {
  let pressed = 0;
  const view = await render(
    createElement(EmptyState, {
      title: "Nothing here",
      ctaLabel: "Show more",
      onPress: () => (pressed += 1),
    }),
  );
  await view.press(view.findByLabel("Show more"));
  assert.equal(pressed, 1);
  await cleanup();
  const busy = await render(
    createElement(EmptyState, { title: "Nothing here", ctaLabel: "Show more", ctaLoading: true }),
  );
  const shown = busy.findByLabel("Show more");
  assert.equal(shown?.getAttribute("aria-disabled"), "true");
  assert.ok(shown?.querySelector('[role="progressbar"]'));
});
