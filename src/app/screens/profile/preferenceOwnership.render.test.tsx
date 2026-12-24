// Screens that read learned preferences show the owner's, never the last account's.
// Run with `node scripts/test-render.mjs src/app/screens/profile/preferenceOwnership.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { DishDetailScreenV2 } from "@/app/screens/detail/DishDetailScreenV2";
import { TastePaletteScreen } from "@/app/screens/profile/TastePaletteScreen";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(async () => {
  await enterScenario("user");
});
afterEach(async () => {
  await cleanup();
  usePreferenceV3Store.getState().resetPreferences();
});

function dislikedDish() {
  const dish = getDataRepository().listPopularNearby()[0]!;
  usePreferenceV3Store.getState().recordFeedback(dish, { action: "dislike" });
  return dish;
}

test("Taste Palette lists the owner's avoided dishes and hides another account's", async () => {
  const dish = dislikedDish();
  let view = await renderScreen(TastePaletteScreen as never, { name: "TastePalette" });
  assert.ok(view.findByLabel(`Stop hiding ${dish.name}`));
  await view.unmount();

  usePreferenceV3Store.setState({ ownerUserId: "someone-else" });
  view = await renderScreen(TastePaletteScreen as never, { name: "TastePalette" });
  assert.equal(view.findByLabel(`Stop hiding ${dish.name}`), null);
});

test("the dish page judges a dish by the owner's dislikes, not another account's", async () => {
  const dish = dislikedDish();
  const route = { name: "DishDetail", params: { dishId: dish.id, source: "home" } };
  let view = await renderScreen(DishDetailScreenV2 as never, route);
  await view.settle();
  assert.match(view.text(), /Not a match for your preferences/);
  await view.unmount();

  usePreferenceV3Store.setState({ ownerUserId: "someone-else" });
  view = await renderScreen(DishDetailScreenV2 as never, route);
  await view.settle();
  assert.ok(view.findByText(dish.name));
  assert.doesNotMatch(view.text(), /Not a match for your preferences/);
});
