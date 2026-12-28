// The one chip: its states, touch area and roles. Run with
// `HUNGRY_DATA_SOURCE=mock node scripts/test-render.mjs src/components/ui/Chip.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { colors } from "@/theme/tokens";

import { Badge } from "./Badge";
import { Chip } from "./Chip";

afterEach(cleanup);

function chipButton(view: Awaited<ReturnType<typeof render>>, label: string) {
  const button = view.findByLabel(label);
  assert.ok(button, `the ${label} chip renders`);
  return button as HTMLElement;
}
const pillOf = (button: HTMLElement) => getComputedStyle(button.firstElementChild as Element);
const rgb = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;

test("a chosen chip is filled in the text colour with a readable label", async () => {
  const on = await render(<Chip label="Halal" selected onPress={() => undefined} />);
  const off = await render(<Chip label="Soup" onPress={() => undefined} />);
  assert.equal(pillOf(chipButton(on, "Halal")).backgroundColor, rgb(colors.light.text));
  assert.equal(pillOf(chipButton(off, "Soup")).backgroundColor, rgb(colors.light.pillFill));
  const label = on.findByText("Halal");
  assert.ok(label, "the label renders");
  assert.equal(getComputedStyle(label).color, rgb(colors.light.bg));
});

test("an action chip looks different from a filter, chosen or not", async () => {
  const action = await render(
    <Chip label="Use my location" tone="action" onPress={() => undefined} />,
  );
  const filter = await render(<Chip label="Open now" onPress={() => undefined} />);
  assert.notEqual(
    pillOf(chipButton(action, "Use my location")).backgroundColor,
    pillOf(chipButton(filter, "Open now")).backgroundColor,
  );
});

test("every chip is a 34pt round pill, but its touch area is 44pt and a tap reaches it", async () => {
  let taps = 0;
  const view = await render(<Chip label="Under S$6" onPress={() => (taps += 1)} />);
  const button = chipButton(view, "Under S$6");
  assert.equal(getComputedStyle(button).minHeight, "44px");
  assert.equal(pillOf(button).minHeight, "34px");
  assert.equal(pillOf(button).borderTopLeftRadius, "999px");
  await view.press(button);
  assert.equal(taps, 1);
});

test("in a form a chip is a checkbox that says whether it is ticked", async () => {
  const view = await render(
    <Chip label="Vegan" accessibilityRole="checkbox" selected onPress={() => undefined} />,
  );
  const box = chipButton(view, "Vegan");
  assert.equal(box.getAttribute("role"), "checkbox");
  assert.equal(box.getAttribute("aria-checked"), "true");
});

test("a recent search has two buttons: the chip searches, its cross takes it off", async () => {
  const calls: string[] = [];
  const view = await render(
    <Chip
      label="laksa"
      onPress={() => calls.push("search")}
      onRemove={{ accessibilityLabel: "Remove laksa", onPress: () => calls.push("remove") }}
    />,
  );
  await view.press(chipButton(view, "laksa"));
  await view.press(chipButton(view, "Remove laksa"));
  assert.deepEqual(calls, ["search", "remove"]);
});

test("a label is a smaller round pill, and only an unconfirmed one has an outline", async () => {
  const view = await render(
    <>
      <Badge label="Halal" accessibilityLabel="Halal" tone="success" />
      <Badge label="Not sure" accessibilityLabel="Not sure" tone="warning" unconfirmed />
    </>,
  );
  const known = getComputedStyle(chipButton(view, "Halal"));
  const unknown = getComputedStyle(chipButton(view, "Not sure"));
  assert.equal(known.minHeight, "24px");
  assert.equal(known.borderTopLeftRadius, "999px");
  assert.notEqual(known.borderTopStyle, "dashed");
  assert.equal(unknown.borderTopStyle, "dashed");
});
