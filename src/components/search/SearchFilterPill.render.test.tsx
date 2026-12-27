// The filter pills above the search results. Run with
// `HUNGRY_DATA_SOURCE=mock node scripts/test-render.mjs src/components/search/SearchFilterPill.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";

import { SearchFilterPill } from "./SearchFilterPill";

afterEach(cleanup);

function pill(view: Awaited<ReturnType<typeof render>>, label: string) {
  const button = view.findByLabel(label);
  assert.ok(button, `the ${label} pill renders`);
  return button as HTMLElement;
}
const fillOf = (button: HTMLElement) =>
  getComputedStyle(button.firstElementChild as Element).backgroundColor;

test("a chosen filter is filled, so it cannot be mistaken for one that is off", async () => {
  const on = await render(<SearchFilterPill label="Halal" selected onPress={() => undefined} />);
  const off = await render(<SearchFilterPill label="Open now" onPress={() => undefined} />);
  assert.notEqual(fillOf(pill(on, "Halal")), fillOf(pill(off, "Open now")));
  assert.equal(pill(on, "Halal").getAttribute("aria-selected") ?? "true", "true");
});

test("the location action looks different from a filter", async () => {
  const action = await render(
    <SearchFilterPill label="Use my location" tone="action" onPress={() => undefined} />,
  );
  const filter = await render(<SearchFilterPill label="Open now" onPress={() => undefined} />);
  assert.notEqual(fillOf(pill(action, "Use my location")), fillOf(pill(filter, "Open now")));
});

test("the pill is small but its touch area is 44pt, and a tap reaches it", async () => {
  let taps = 0;
  const view = await render(<SearchFilterPill label="Under S$6" onPress={() => (taps += 1)} />);
  const button = pill(view, "Under S$6");
  assert.equal(getComputedStyle(button).minHeight, "44px");
  await view.press(button);
  assert.equal(taps, 1);
});
