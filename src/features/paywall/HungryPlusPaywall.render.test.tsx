import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";
import Purchases from "react-native-purchases";

import { cleanup, render } from "@/test/render";
import { HungryPlusPaywallScreen } from "@/features/paywall/HungryPlusPaywall";
import { HungryPlusQuickSheet } from "@/features/paywall/HungryPlusQuickSheet";
import { HungryPlusWelcomeSplash } from "@/features/paywall/HungryPlusWelcomeSplash";
import { HungryPlusTourOverlay } from "@/features/paywall/HungryPlusTourOverlay";
import { useHungryPlusStore } from "@/store/useHungryPlusStore";

beforeEach(() => {
  useHungryPlusStore.getState().reset();
});

afterEach(async () => {
  await cleanup();
});

test("HungryPlusPaywall renders hero, showcase sections, and 3-column plan picker", async () => {
  const view = await render(
    createElement(HungryPlusPaywallScreen, {
      source: "settings",
      isBetaMode: true,
      onClose: () => undefined,
    }),
  );
  assert.ok(view.findByText("Try Hungry+"));
  assert.ok(view.findByText("Live Craving & Streak Widgets"));
  assert.ok(view.findByText("Decide faster with Meal Squad"));
  assert.ok(view.findByText("Smart Food Notes"));
  assert.ok(view.findByText("Free vs Hungry+"));
  assert.ok(view.findByText("Pick your plan"));
  assert.ok(view.findByText("Monthly"));
  assert.ok(view.findByText("Yearly"));
  assert.ok(view.findByText("Lifetime"));
});

test("HungryPlusQuickSheet shows monthly drop and See Hungry+ CTA", async () => {
  const view = await render(
    createElement(HungryPlusQuickSheet, {
      visible: true,
      onClose: () => undefined,
      onSeeHungryPlus: () => undefined,
    }),
  );
  assert.ok(view.findByText("Hungry+ Benefits"));
  assert.ok(view.findByText("Kopitiam Gold Frame"));
  assert.ok(view.findByText("See Hungry+"));
});

test("HungryPlusWelcomeSplash and 6-step HungryPlusTourOverlay render cleanly", async () => {
  const splash = await render(
    createElement(HungryPlusWelcomeSplash, {
      onStartTour: () => undefined,
      onFinish: () => undefined,
    }),
  );
  assert.ok(splash.findByText("Welcome to Hungry+"));
  assert.ok(splash.findByText("Show me around"));
  await cleanup();

  useHungryPlusStore.getState().startTour();
  const tour = await render(createElement(HungryPlusTourOverlay));
  assert.ok(tour.findByText("STEP 1 OF 6"));
  assert.ok(tour.findByText("Find it here: Adaptive Picks"));
});

test("a beta build says free only while no store plan is loaded; a plan the store sells shows its price", async () => {
  const screen = () =>
    createElement(HungryPlusPaywallScreen, {
      source: "settings",
      isBetaMode: true,
      onClose: () => undefined,
    });
  const free = await render(screen());
  await free.settle();
  assert.ok(free.findByLabel("Activate Hungry+ Beta"));
  assert.match(free.text(), /Free during beta/);
  await cleanup();

  const store = Purchases as unknown as Record<string, unknown>;
  const originals = {
    configure: store.configure,
    getOfferings: store.getOfferings,
    getCustomerInfo: store.getCustomerInfo,
  };
  const key = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = "test";
  Object.assign(store, {
    configure: () => undefined,
    getCustomerInfo: async () => ({ entitlements: { active: {} } }),
    getOfferings: async () => ({
      current: {
        availablePackages: [
          {
            identifier: "$rc_annual",
            product: { price: 29.98, priceString: "S$29.98", currencyCode: "SGD" },
          },
        ],
      },
    }),
  });
  try {
    const sold = await render(screen());
    await sold.settle();
    assert.equal(sold.findByLabel("Activate Hungry+ Beta"), null);
    assert.ok(sold.findByLabel("Subscribe · S$29.98"));
    assert.doesNotMatch(sold.text(), /Free during beta/);
    // Monthly is not in the store here, so choosing it still gives the free pass.
    await sold.press(sold.findByText("Monthly"));
    assert.ok(sold.findByLabel("Activate Hungry+ Beta"));
  } finally {
    Object.assign(store, originals);
    if (key === undefined) delete process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
    else process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = key;
  }
});
