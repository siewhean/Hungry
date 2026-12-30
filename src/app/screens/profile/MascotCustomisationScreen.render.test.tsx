import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

  assert.match(view.text(), /Classic Bao/);
  assert.match(view.text(), /Original Bao/);

  // Tap Burger Bao look tile -> equips burger look immediately
  await view.press(view.findByTestId("bao-look-tile-burger"));
  assert.equal(useMascotStore.getState().equippedBaoLook, "burger");

  // Tap Laksa tile -> shows 3 / 20 distinct Laksa dishes tried & Find Laksa nearby CTA (never Hungry+ unlock)
  await view.press(view.findByTestId("mascot-tile-laksa"));
  assert.match(view.text(), /Singapore Noodle Collection/);
  assert.doesNotMatch(view.text(), /Legacy|2D/);
  assert.match(view.text(), /3 \/ 20 distinct Laksa dishes tried/);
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

test("mood and flair buttons tell a screen reader which one is picked", () => {
  // react-native-web drops accessibilityState, so check the source: Chip turns `selected` into it.
  const source = readFileSync("src/app/screens/profile/MascotCustomisationScreen.tsx", "utf8");
  const chip = readFileSync("src/components/ui/Chip.tsx", "utf8");
  assert.match(
    chip,
    /accessibilityState=\{isChecked \? \{ checked: selected, disabled \} : \{ selected, disabled \}\}/,
  );
  assert.match(source, /<Chip[^>]*selected=\{selectedMood === mood\.id\}/);
  assert.match(source, /<Chip[^>]*selected=\{active\}/);
  assert.match(source, /<Chip[^>]*selected=\{equippedFlairAchievementId === null\}/);
});
