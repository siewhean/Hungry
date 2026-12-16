// The Home row of dietary dishes from the catalogue: a skeleton while its first page loads, a
// small Try again when it fails, and See all only when the dish list can show the same dishes.
// Run with `node scripts/test-render.mjs src/components/discover/home/DietaryNearbyRail.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { createElement } from "react";

import { DietaryNearbyRail } from "@/components/discover/home/DietaryNearbyRail";
import type { Bite } from "@/lib/services/types";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

function bite(id: string): Bite {
  return {
    id: `bite-${id}`,
    authorId: "venue-v1",
    authorName: "Green Stall",
    dishId: id,
    dishName: `Veggie Bowl ${id}`,
    venueId: `v-${id}`,
    venueName: "Green Stall",
    unitNumber: "",
    buildingId: "b1",
    buildingName: "Maxwell",
    photoUrl: "",
    mediaUrls: [],
    imageSourceType: "local_fallback",
    caption: "",
    tasteStamp: { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    cravingCount: 0,
    savedCount: 0,
    rating: 0,
    price: 5,
    expiresAt: "2026-12-01T00:00:00Z",
    createdAt: "2026-12-01T00:00:00Z",
  } as Bite;
}

function props(overrides: Partial<Parameters<typeof DietaryNearbyRail>[0]> = {}) {
  return {
    canSeeAll: true,
    getCardLabel: (item: Bite) => item.dishName,
    isVisible: false,
    layout: { cardWidth: 160, contentGap: 12, imageHeight: 120, screenWidth: 390 },
    onOpenBite: () => undefined,
    onPrefetchBite: () => undefined,
    onPrefetchCollection: () => undefined,
    resetKey: "test",
    title: "Vegetarian dishes near you",
    cards: [] as Bite[],
    seeAllFilter: "Vegetarian" as string | null,
    onOpenDishList: () => undefined,
    isLoadingFirst: false,
    isPageLoading: false,
    hasFailed: false,
    onRetry: () => undefined,
    onReachEnd: () => undefined,
    isLoadingMore: false,
    ...overrides,
  };
}

test("while the first page loads the row keeps its title, so Home never says nothing matched", async () => {
  const view = await render(createElement(DietaryNearbyRail, props({ isLoadingFirst: true })));
  assert.match(view.text(), /Vegetarian dishes near you/);
});

test("with no dishes and nothing loading, the row is gone", async () => {
  const view = await render(createElement(DietaryNearbyRail, props()));
  assert.equal(view.text(), "");
});

test("a failed first page offers Try again", async () => {
  let retried = 0;
  const view = await render(
    createElement(DietaryNearbyRail, props({ hasFailed: true, onRetry: () => (retried += 1) })),
  );
  assert.match(view.text(), /Couldn't load these dishes/);
  await view.press(view.findByLabel("Try loading Vegetarian dishes near you again"));
  assert.equal(retried, 1);
});

test("See all opens the dish list with the row's filter, and hides when there is none", async () => {
  const opened: string[] = [];
  const view = await render(
    createElement(
      DietaryNearbyRail,
      props({ cards: [bite("1"), bite("2")], onOpenDishList: (filter) => opened.push(filter) }),
    ),
  );
  assert.match(view.text(), /Veggie Bowl 1/);
  await view.press(view.findByLabel("See all: Vegetarian dishes near you"));
  assert.deepEqual(opened, ["Vegetarian"]);
  await cleanup();

  const hidden = await render(
    createElement(
      DietaryNearbyRail,
      props({
        cards: [bite("1")],
        title: "Dishes for your needs",
        subtitle: "Halal · Nut-free",
        seeAllFilter: null,
      }),
    ),
  );
  assert.match(hidden.text(), /Halal · Nut-free/);
  assert.equal(hidden.findByLabel("See all: Dishes for your needs, Halal · Nut-free"), null);
});
