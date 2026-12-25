import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getDataRepository, getHungryService } from "@/lib/services/serviceProvider";
import { cleanup, renderScreen } from "@/test/render";
import { PostComposerScreen } from "./PostComposerScreen";

afterEach(cleanup);

test("legacy composer loads a route-selected dish that is absent from the local repository", async (context) => {
  const repository = getDataRepository();
  const sample = repository.listPopularNearby()[0];
  assert.ok(sample);
  const dish = { ...sample, id: "server-only-post-dish" };
  assert.equal(repository.getDishById(dish.id), undefined);
  let finishLookup: (result: typeof dish) => void = () => assert.fail("lookup not started");
  const lookup = context.mock.method(getHungryService().discovery, "getDish", (id: string) => {
    assert.equal(id, dish.id);
    return new Promise<typeof dish>((resolve) => {
      finishLookup = resolve;
    });
  });
  const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const original = flags.foodPortfolioEnabled;
  flags.foodPortfolioEnabled = false;
  try {
    const view = await renderScreen(PostComposerScreen as never, {
      name: "Post",
      params: { dishId: dish.id },
    });
    assert.equal(lookup.mock.callCount(), 1);
    assert.ok(view.findByText("Loading dish…"));
    assert.equal(view.findByLabel("Find a dish to post about"), null);

    finishLookup(dish);
    await view.settle();

    assert.ok(view.findByLabel(`Change dish, currently ${dish.name}`));
    assert.equal(view.findByText("Loading dish…"), null);
  } finally {
    flags.foodPortfolioEnabled = original;
  }
});

test("legacy composer offers an explicit picker when the requested dish no longer exists", async (context) => {
  context.mock.method(getHungryService().discovery, "getDish", async () => undefined);
  const flags = FEATURE_FLAGS as unknown as Record<string, boolean>;
  const original = flags.foodPortfolioEnabled;
  flags.foodPortfolioEnabled = false;
  try {
    const view = await renderScreen(PostComposerScreen as never, {
      name: "Post",
      params: { dishId: "unavailable-post-dish" },
    });
    assert.ok(view.findByLabel("Find a dish to post about"));
    assert.match(view.text(), /That dish couldn’t be loaded/);
    assert.equal(view.findByText("Loading dish…"), null);
  } finally {
    flags.foodPortfolioEnabled = original;
  }
});
