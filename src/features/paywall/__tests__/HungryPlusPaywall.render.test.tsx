import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { HungryPlusPaywall } from "@/features/paywall/HungryPlusPaywall";
import { cleanup, render } from "@/test/render";

afterEach(async () => {
  await cleanup();
});

test("the beta paywall says coming soon, sells nothing and its only action closes", async () => {
  let closed = 0;
  const view = await render(
    createElement(HungryPlusPaywall, {
      source: "settings",
      isBetaMode: true,
      onClose: () => {
        closed += 1;
      },
    }),
  );

  assert.match(view.text(), /Hungry\+ is coming soon/);
  assert.match(view.text(), /Nothing is for sale yet/);
  assert.doesNotMatch(
    view.text(),
    /Start subscription|Restore purchases|free trial|Free during beta/,
  );
  assert.doesNotMatch(view.text(), /Widgets|Tingkat|crate/i);
  assert.equal(view.findByTestId("hungry-plus-purchase"), null);

  await view.press(view.findByTestId("hungry-plus-beta-close"));
  assert.equal(closed, 1);
});

test("an outfit try-on chip dresses the hero Munchy and says so", async () => {
  const view = await render(
    createElement(HungryPlusPaywall, { source: "settings", isBetaMode: true, onClose: () => {} }),
  );
  const laksa = view.findByLabel("Try the Laksa outfit on Munchy");
  assert.ok(laksa);
  await view.press(laksa);
  // react-native-web drops aria-selected on buttons, so check what the hero now says.
  assert.ok(view.findByLabel("Munchy wearing the Laksa outfit"));
});

test("with billing on but no store configured, people see a friendly message and no prices", async () => {
  const view = await render(
    createElement(HungryPlusPaywall, { source: "settings", isBetaMode: false, onClose: () => {} }),
  );
  assert.match(view.text(), /Purchases aren't available on this device right now\./);
  assert.doesNotMatch(view.text(), /S\$\d/);
  assert.equal(view.findByTestId("hungry-plus-purchase"), null);
});
