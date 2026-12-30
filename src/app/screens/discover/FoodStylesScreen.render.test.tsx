// The Popular dishes page: every dish as a picture circle, with pinning. Run with
// `HUNGRY_DATA_SOURCE=mock node scripts/test-render.mjs src/app/screens/discover/FoodStylesScreen.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { createElement } from "react";
import { Dimensions } from "react-native";

import { POPULAR_FOOD_STYLES } from "@/features/discover/popularFoodStyles";
import { useFeedFeedbackStore } from "@/store/useFeedFeedbackStore";
import { cleanup, render } from "@/test/render";

import { FoodStylesScreen } from "./FoodStylesScreen";

beforeEach(() => useFeedFeedbackStore.getState()._reset());
afterEach(async () => {
  await cleanup();
  useFeedFeedbackStore.getState()._reset();
});

const labelsStarting = (...starts: string[]) =>
  Array.from(document.body.querySelectorAll("[aria-label]"))
    .map((element) => element.getAttribute("aria-label") ?? "")
    .filter((label) => starts.some((start) => label.startsWith(start)));
const dishLabels = () => labelsStarting("Search for ");
/** In edit mode a dish says what a tap does to the favourites, not that it searches. */
const editLabels = () => labelsStarting("Add ", "Remove ").filter((l) => / favourites$/.test(l));

test("the page has no sub-heading and no longer lists Chilli Chicken Rice", async () => {
  const view = await render(createElement(FoodStylesScreen));
  const text = view.text();
  assert.match(text, /Hawker Dishes/);
  assert.doesNotMatch(text, /Popular dishes/);
  assert.doesNotMatch(text, /Pick a dish/);
  assert.equal(
    POPULAR_FOOD_STYLES.some((style) => style.id === "spice-chicken-rice"),
    false,
  );
  assert.equal(
    dishLabels().some((label) => /Chilli Chicken Rice/.test(label)),
    false,
  );
});

test("Edit favourites turns taps into pins, shows the star, and puts pinned dishes first", async () => {
  const view = await render(createElement(FoodStylesScreen));
  assert.equal(document.body.querySelectorAll("[data-testid='favourite-star']").length, 0);
  const lastDish = (dishLabels().at(-1) ?? "").replace("Search for ", "");

  assert.equal(document.body.querySelectorAll("[data-testid='favourite-star-empty']").length, 0);
  await view.press(view.findByLabel("Edit favourites"));
  assert.doesNotMatch(view.text(), /Edit favourites/, "the button is an icon, with no text");
  assert.doesNotMatch(view.text(), /Tap the dishes you want first/);
  assert.equal(
    document.body.querySelectorAll("[data-testid='favourite-star-empty']").length,
    editLabels().length,
    "every dish shows a grey star while editing",
  );
  assert.deepEqual(dishLabels(), [], "no dish claims to search while editing");
  await view.press(view.findByLabel(`Add ${lastDish} to favourites`));

  assert.equal(useFeedFeedbackStore.getState().favouriteFoodStyleIds.length, 1);
  assert.equal(document.body.querySelectorAll("[data-testid='favourite-star']").length, 1);
  assert.equal(
    document.body.querySelectorAll("[data-testid='favourite-star-empty']").length,
    editLabels().length - 1,
    "the pinned dish has the gold star, the rest stay grey",
  );
  assert.equal(
    editLabels()[0],
    `Remove ${lastDish} from favourites`,
    "the pinned dish moved to the front",
  );
  assert.equal(view.navigation.calls.length, 0, "editing does not search");

  await view.press(view.findByLabel(`Remove ${lastDish} from favourites`));
  assert.equal(useFeedFeedbackStore.getState().favouriteFoodStyleIds.length, 0);

  await view.press(view.findByLabel("Done editing favourites"));
  assert.equal(document.body.querySelectorAll("[data-testid='favourite-star-empty']").length, 0);
});

test("outside edit mode a tap searches for the dish and pins nothing", async () => {
  const view = await render(createElement(FoodStylesScreen));
  await view.press(view.findByLabel(dishLabels()[0]));
  assert.equal(useFeedFeedbackStore.getState().favouriteFoodStyleIds.length, 0);
  assert.equal(view.navigation.calls.at(-1)?.method, "navigate");
  assert.equal(view.navigation.calls.at(-1)?.args[0], "SearchResults");
});

test("on a tablet the columns are counted from the page's own width, not the window's", async () => {
  const originalGet = Dimensions.get;
  Dimensions.get = (dimension) => ({ ...originalGet(dimension), width: 1024 });
  try {
    await render(createElement(FoodStylesScreen));
    const widths = Array.from(document.body.querySelectorAll<HTMLElement>("[style*='%']"))
      .map((element) => parseFloat(element.style.width))
      .filter((width) => width > 0 && width < 100);
    assert.ok(widths.length > 0, "the tiles share the row");
    assert.ok(Math.max(...widths) >= 20, `at most five columns in 440 pt, got ${widths[0]}%`);
  } finally {
    Dimensions.get = originalGet;
  }
});
