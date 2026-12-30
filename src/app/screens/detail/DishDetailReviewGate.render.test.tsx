// Review from a dish page: away from the stall a "Did you try it?" card comes before the review.
// Run with `node scripts/test-render.mjs <this file>`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { DishDetailScreenV2 } from "@/app/screens/detail/DishDetailScreenV2";
import {
  getDataRepository,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import { useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const baseProvider = getServiceProvider();
let restores: (() => void)[] = [];

beforeEach(async () => {
  await enterScenario("user");
});
afterEach(async () => {
  await cleanup();
  for (const restore of restores.reverse()) restore();
  restores = [];
  setServiceProvider(baseProvider);
});

const STALL_PIN = { latitude: 1.3404, longitude: 103.7066 };

/** A dish whose stall has a map pin, not tried or reviewed by this diner. */
function pickDish() {
  const repository = getDataRepository();
  const dish = repository.listPopularNearby()[0];
  const venue = repository.getVenueById(dish.venueId);
  assert.ok(venue, "the mock dish has a stall");
  const pinned = { ...venue, latitude: STALL_PIN.latitude, longitude: STALL_PIN.longitude };
  const original = repository.getVenueById;
  repository.getVenueById = ((id: string) =>
    id === dish.venueId ? pinned : original.call(repository, id)) as never;
  restores.push(() => {
    repository.getVenueById = original;
  });
  const profile = useProfileStore.getState().profile;
  useProfileStore.setState({
    profile: {
      ...profile,
      reviewedDishIds: profile.reviewedDishIds.filter((id) => id !== dish.id),
    },
  });
  return { dish, pin: STALL_PIN };
}

function setLocation(state: Partial<ReturnType<typeof useLocationStore.getState>>) {
  const before = useLocationStore.getState();
  useLocationStore.setState(state);
  restores.push(() => useLocationStore.setState(before, true));
}

function stubTried() {
  const original = useProfileStore.getState().setDishTried;
  const calls: [string, boolean][] = [];
  useProfileStore.setState({
    setDishTried: async (id: string, tried: boolean) => {
      calls.push([id, tried]);
      return true;
    },
  });
  restores.push(() => useProfileStore.setState({ setDishTried: original }));
  return calls;
}

async function open(dishId: string) {
  return renderScreen(DishDetailScreenV2 as never, {
    name: "DishDetail",
    params: { dishId, source: "home" },
  });
}

const reviewNavigations = (view: Awaited<ReturnType<typeof open>>) =>
  view.navigation.calls.filter((call) => call.args[0] === "ReviewStack");

test("away from the stall: Write a review asks first and does not open the review", async () => {
  const { dish } = pickDish();
  setLocation({ permission: "denied", manualCoordinate: undefined });
  const view = await open(dish.id);
  await view.press(view.findByLabel("Write a review"));
  assert.ok(view.findByText(`Did you try ${dish.name}?`), "the card is on screen");
  assert.equal(reviewNavigations(view).length, 0, "the review has not opened");
  // The position is unknown here, so the card must not say where the diner is.
  assert.doesNotMatch(view.text(), /You're not at/);
});

test("No closes the card: nothing is marked and no review opens", async () => {
  const { dish } = pickDish();
  const calls = stubTried();
  setLocation({ permission: "denied", manualCoordinate: undefined });
  const view = await open(dish.id);
  await view.press(view.findByLabel("Write a review"));
  await view.press(view.findByText("No"));
  assert.equal(view.findByText(`Did you try ${dish.name}?`), null, "the card is gone");
  assert.deepEqual(calls, []);
  assert.equal(reviewNavigations(view).length, 0);
});

test("Yes marks the dish tried, then opens the review", async () => {
  const { dish } = pickDish();
  const calls = stubTried();
  setLocation({ permission: "denied", manualCoordinate: undefined });
  const view = await open(dish.id);
  await view.press(view.findByLabel("Write a review"));
  await view.press(view.findByText("Yes, I tried it"));
  assert.deepEqual(calls, [[dish.id, true]]);
  const [navigation] = reviewNavigations(view);
  assert.deepEqual(navigation?.args, [
    "ReviewStack",
    { screen: "ReviewMain", params: { venueId: dish.venueId, dishId: dish.id } },
  ]);
});

test("at the stall: the review opens straight away, no card", async () => {
  const { dish, pin } = pickDish();
  setLocation({ permission: "granted", currentLocation: pin, manualCoordinate: undefined });
  const view = await open(dish.id);
  await view.press(view.findByLabel("Write a review"));
  assert.equal(view.findByText(`Did you try ${dish.name}?`), null);
  assert.equal(reviewNavigations(view).length, 1);
});
