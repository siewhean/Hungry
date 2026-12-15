import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { HungryPlusPaywallRouteScreen } from "@/app/screens/paywall/HungryPlusPaywallRouteScreen";
import { cleanup, renderScreen } from "@/test/render";

afterEach(cleanup);

test("the web paywall offers legal details without a trial or unsupported store controls", async () => {
  const view = await renderScreen(HungryPlusPaywallRouteScreen as never, {
    name: "HungryPlusPaywall",
  });
  assert.match(view.text(), /Store plans are currently unavailable/);
  assert.match(view.text(), /Terms/);
  assert.match(view.text(), /Privacy/);
  assert.doesNotMatch(view.text(), /free trial|days free|Retry store plans|Restore Purchases/i);
});

test("the mascot can render before the native rig is available", async () => {
  const { createElement } = await import("react");
  const { MunchyMascot } = await import("./MunchyMascot");
  const { render } = await import("@/test/render");
  const view = await render(createElement(MunchyMascot, { fallbackImage: { uri: "asset://munchy" } }));
  assert.ok(view.findByLabel("Munchy mascot"));
});

test("the squads preview explains the group limit", async () => {
  const { createElement } = await import("react");
  const { SquadsShowcase } = await import("./PaywallPreviews");
  const { render } = await import("@/test/render");
  const view = await render(createElement(SquadsShowcase));
  assert.match(view.text(), /Up to 6 friends/);
});

test("paywall tracking attributes a view without claiming a transaction", async () => {
  const { createPaywallAnalytics } = await import("./hungryPlusAnalytics");
  const captured: string[] = [];
  createPaywallAnalytics({ capture: (name) => { captured.push(name); } }).trackViewed({
    source: "settings",
  });
  assert.deepEqual(captured, ["paywall_viewed"]);
});

test("unsupported store boundaries reject restore and purchase without native calls", async () => {
  const { createElement } = await import("react");
  const { useHungryPlusPurchases } = await import("./useHungryPlusPurchases");
  const { render } = await import("@/test/render");
  let restored: ReturnType<ReturnType<typeof useHungryPlusPurchases>["restorePurchases"]> | undefined;
  let purchase: ReturnType<ReturnType<typeof useHungryPlusPurchases>["purchasePlan"]> | undefined;
  function UnsupportedStore() {
    const store = useHungryPlusPurchases(false);
    restored = store.restorePurchases();
    purchase = store.purchasePlan("yearly");
    return null;
  }
  await render(createElement(UnsupportedStore));
  assert.equal(await restored, "failed");
  assert.equal((await purchase)?.success, false);
});

test("paywall pill lettering remains legible on its solid colour", async () => {
  const { hungryPlusTokens } = await import("./hungryPlusTokens");
  function luminance(hex: string) {
    const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
    const linear = channels.map((channel) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  }
  const { pillBg, pillText } = hungryPlusTokens.accent;
  assert.ok((luminance(pillBg) + 0.05) / (luminance(pillText) + 0.05) >= 4.5);
});
