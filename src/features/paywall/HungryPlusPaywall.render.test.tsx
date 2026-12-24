import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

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
