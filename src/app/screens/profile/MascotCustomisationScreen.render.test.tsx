import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { MascotCustomisationScreen } from "@/app/screens/profile/MascotCustomisationScreen";
import { useMascotStore } from "@/store/useMascotStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(async () => {
  await enterScenario("user");
  useMascotStore.getState().reset();
});

afterEach(async () => {
  await cleanup();
  useMascotStore.getState().reset();
});

test("MascotCustomisationScreen shows progress for locked costumes and Wear button for unlocked ones", async () => {
  // Give user 3 distinct Laksa dishes (still locked)
  for (let i = 1; i <= 3; i += 1) {
    useMascotStore.getState().recordDishTry({ id: `laksa-${i}`, name: `Laksa #${i}` });
  }

  const view = await renderScreen(MascotCustomisationScreen as never, {
    name: "MascotCustomisation",
  });

  assert.match(view.text(), /Classic Munchy/);
  assert.match(view.text(), /Original Munchy/);

  // Tap Laksa tile -> shows "3 of 20 different Laksa dishes tried" & Find Laksa nearby CTA (never Hungry+ unlock)
  await view.press(view.findByTestId("mascot-tile-laksa"));
  assert.match(view.text(), /Singapore Noodle Collection/);
  assert.match(view.text(), /3 of 20 different Laksa dishes tried/);
  // Tiles say "3 of 20", never the terse "3/20", and the tile reports its selected state.
  assert.doesNotMatch(view.text(), /\d+\/20/);
  assert.ok(view.findByLabel("Laksa outfit, 3 of 20 dishes tried"));
  assert.ok(view.findByTestId("mascot-find-nearby-button"));
  assert.doesNotMatch(view.text(), /Hungry\+/);

  // Unlock Laksa (17 more distinct dishes -> 20)
  for (let i = 4; i <= 20; i += 1) {
    useMascotStore.getState().recordDishTry({ id: `laksa-${i}`, name: `Laksa #${i}` });
  }
  await view.settle();

  const wearBtn = view.findByTestId("mascot-wear-button");
  assert.ok(wearBtn);
  await view.press(wearBtn);
  assert.equal(useMascotStore.getState().equippedCostumeSlug, "laksa");
});
