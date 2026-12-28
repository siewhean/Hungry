// The medal offered after a dish is posted: when it is asked, what is saved, and what the sheet
// around it says. Run with
// `node scripts/test-render.mjs src/components/foodRanking/MedalOfferRow.render.test.tsx`.

import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { ReviewSuccessModal } from "@/app/screens/review/ReviewSuccessModal";
import { MedalOfferRow } from "@/components/foodRanking/MedalOfferRow";
import { getHungryService } from "@/lib/services/serviceProvider";
import { FoodRankingUnavailableError } from "@/lib/services/foodRankingUnavailable";
import type { Bite, FoodRankingItemInput, RankedDish } from "@/lib/services/types";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(() => enterScenario("user"));
afterEach(async () => {
  await cleanup();
  useUIStore.getState().hideReviewSuccess();
  while (restores.length) restores.pop()!();
});

const bite = (id: string) =>
  ({ id, dishId: `dish-${id}`, dishName: "Laksa", createdAt: "2026-11-06T10:00:00Z" }) as Bite;

function serve(posted: string[], ranked: string[], announced = false) {
  const { foodPortfolio, foodRanking } = getHungryService();
  const saved: FoodRankingItemInput[][] = [];
  stub(foodPortfolio, "getDiary", async () =>
    posted.map((id) => ({
      post: bite(id),
      visibility: "public" as const,
      dishFoodType: "Laksa",
      pickKinds: [],
    })),
  );
  stub(foodRanking, "getRanking", async (_userId, foodType) => ({
    foodType,
    dishes: ranked.map(
      (id, index): RankedDish => ({ place: index + 1, post: bite(id), styleValues: [] }),
    ),
    likeCount: 0,
    viewerHasLiked: false,
  }));
  stub(foodRanking, "saveRanking", async (_foodType, items) => {
    saved.push([...items]);
    return { announced };
  });
  return saved;
}

async function offer() {
  const said: string[] = [];
  const view = await render(
    createElement(MedalOfferRow, {
      postId: "new",
      foodType: "Laksa",
      onStatus: (status) => said.push(status),
      onRankFood: (food) => said.push(`rank ${food}`),
    }),
  );
  await view.settle();
  return { said, view };
}

test("the third dish of a food is offered a medal, and silver moves the old silver down", async () => {
  const saved = serve(["new", "a", "b"], ["a", "b"], true);
  const { said, view } = await offer();
  assert.match(view.text(), /This is your 3rd laksa\. Does it earn a medal\?/);
  await view.press(view.findByLabel("Silver medal"));
  await view.settle();
  assert.deepEqual(
    saved.map((items) => items.map((item) => item.postId)),
    [["a", "new", "b"]],
  );
  assert.match(view.text(), /Silver it is\. Your followers will hear about it\./);
  assert.deepEqual(said, ["offered", "given"]);
});

test("nothing is asked for the first two dishes of a food", async () => {
  serve(["new", "a"], []);
  const { said, view } = await offer();
  assert.ok(!view.findByTestId("medal-offer"));
  assert.deepEqual(said, ["none"]);
});

test("a silver with no gold yet opens the ranking instead of becoming gold", async () => {
  const saved = serve(["new", "a", "b"], []);
  const { said, view } = await offer();
  await view.press(view.findByLabel("Silver medal"));
  assert.deepEqual(saved, []);
  assert.deepEqual(said, ["offered", "rank Laksa"]);
});

test("where rankings are not there yet, the row stays away quietly", async () => {
  serve(["new", "a", "b"], []);
  stub(getHungryService().foodRanking, "getRanking", async () => {
    throw new FoodRankingUnavailableError();
  });
  const { view } = await offer();
  assert.ok(!view.findByTestId("medal-offer"));
});

test("Review posted puts the medal first, then goes back to a plain Done", async () => {
  serve(["new", "a", "b"], ["a"]);
  useUIStore.getState().showReviewSuccess({
    reviewId: "r1",
    dishName: "Katong Laksa",
    venueName: "Laksa Stall",
    xpEarned: 0,
    portfolioPostId: "new",
    foodType: "Laksa",
  } as never);
  const view = await render(createElement(ReviewSuccessModal, { onOpenHistory: () => undefined }));
  await view.settle();
  assert.ok(view.findByText("Posted"));
  assert.ok(view.findByText("Not now"));
  assert.ok(!view.findByText("Open review history"), "one question at a time");
  await view.press(view.findByLabel("Gold medal"));
  await view.settle();
  assert.match(view.text(), /Gold it is\./);
  await view.press(view.findByText("Done"));
  assert.equal(useUIStore.getState().reviewSuccess, null);
});
