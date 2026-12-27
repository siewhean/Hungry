// Crave deals from the saved cache first, so the diner's dietary needs have to hold there too.
// Run with `node scripts/test-render.mjs src/app/screens/discover/CraveScreen.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { CraveScreen } from "@/app/screens/discover/CraveScreen";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(async () => {
  await enterScenario("user");
});
afterEach(cleanup);

test("every saved dish Crave deals meets the diner's dietary needs", async () => {
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, dietaryPreferences: ["vegetarian"] },
  }));
  const repository = getDataRepository();
  const all = repository
    .listBuildings()
    .flatMap((building) => repository.listVenuesByBuilding(building.id))
    .flatMap((venue) => repository.listDishesByVenue(venue.id));
  const safeNames = new Set(
    all.filter((dish) => dish.dietaryFlags.includes("vegetarian")).map((dish) => dish.name),
  );
  assert.ok(safeNames.size > 0 && safeNames.size < all.length, "the saved dishes are mixed");

  const view = await renderScreen(CraveScreen as never, { name: "Crave" });
  let seen = 0;
  for (; seen < 20; seen += 1) {
    const pass = document.body.querySelector("[aria-label^='Pass on ']");
    if (!pass) break;
    const name = pass.getAttribute("aria-label")!.replace("Pass on ", "");
    assert.ok(safeNames.has(name), `${name} is not vegetarian`);
    await view.press(pass as never);
    await new Promise((resolve) => setTimeout(resolve, 350));
    await view.settle();
    if (seen >= 4) break;
  }
  assert.ok(seen > 0, "a deck was dealt");
});
