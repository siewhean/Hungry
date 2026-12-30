// StallHelpFillCard, StallHeroFallback, StallMenuDish and StallVisitedSheet: the stall page's
// own pieces. Run with `npm run test:render`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { FoodDirectorySection } from "@/components/stall/FoodDirectorySection";
import { StallHelpFillCard } from "@/components/stall/StallHelpFillCard";
import { StallHeroFallback } from "@/components/stall/StallHeroFallback";
import {
  menuDishAccessibilityLabel,
  shouldUseMenuList,
  menuHasPhotos,
  StallMenuDishCard,
  StallMenuDishRow,
} from "@/components/stall/StallMenuDish";
import { StallReviewCard } from "@/components/stall/StallReviewCard";
import { StallVisitedSheet } from "@/components/stall/StallVisitedSheet";
import { cleanup, render } from "@/test/render";
import type { DishDetail, VenueSummary } from "@/types/domain";

afterEach(cleanup);

const dishOf = (overrides: Partial<DishDetail>): DishDetail =>
  ({
    id: "dish-1",
    name: "Laksa",
    price: 5.5,
    priceRange: "",
    imageUrl: "",
    gallery: [],
    mustOrder: false,
    reviewCount: 0,
    rating: 0,
    availabilityFlags: [],
    ...overrides,
  }) as unknown as DishDetail;

test("StallHelpFillCard names only what is missing and offers one row per ask", async () => {
  const asked: string[] = [];
  const view = await render(
    createElement(StallHelpFillCard, {
      missing: ["menu", "reviews"],
      onAddMenuPhoto: () => asked.push("menu"),
      onAddDish: () => asked.push("dish"),
    }),
  );
  assert.match(view.container.textContent ?? "", /No menu or reviews yet\. Help the next diner\./);
  assert.ok(!view.container.textContent?.includes("Add opening hours"), "no hours ask when absent");
  await view.press(view.findByText("Add a menu photo"));
  await view.press(view.findByText("Add a dish you ate"));
  assert.deepEqual(asked, ["menu", "dish"]);
});

test("StallHeroFallback shows initials when the stall has no logo, and says the photo is unavailable", async () => {
  const view = await render(
    createElement(StallHeroFallback, { name: "Ah Seng Laksa", width: 320, height: 190 }),
  );
  assert.ok(view.findByLabel("Ah Seng Laksa photo unavailable"));
});

test("menuDishAccessibilityLabel reads the name, must order and the price or sold out", () => {
  assert.equal(menuDishAccessibilityLabel(dishOf({})), "Laksa, S$5.50");
  assert.equal(
    menuDishAccessibilityLabel(dishOf({ mustOrder: true })),
    "Laksa, must order, S$5.50",
  );
  assert.match(
    menuDishAccessibilityLabel(dishOf({ availabilityFlags: ["sold_out"] })),
    /sold out today/,
  );
});

test("shouldUseMenuList switches to rows when fewer than half the dishes have photos", () => {
  const photo =
    "https://frluxwpqqyomiqmjzavd.supabase.co/storage/v1/object/public/dish-photos/laksa.jpg";
  assert.equal(shouldUseMenuList([]), false);
  assert.equal(shouldUseMenuList([dishOf({ id: "a" }), dishOf({ id: "b" })]), true);
  assert.equal(
    shouldUseMenuList([dishOf({ id: "a", imageUrl: photo }), dishOf({ id: "b", imageUrl: photo })]),
    false,
  );
});

test("menu tiles and rows are buttons that open their own dish", async () => {
  const opened: string[] = [];
  const dish = dishOf({ id: "dish-9", name: "Chicken Rice" });
  const card = await render(
    createElement(StallMenuDishCard, {
      dish,
      width: 160,
      isLeftColumn: true,
      onPress: (picked: DishDetail) => opened.push(`card:${picked.id}`),
    }),
  );
  await card.press(card.findByLabel("Chicken Rice, S$5.50"));
  await cleanup();
  const row = await render(
    createElement(StallMenuDishRow, {
      dish,
      onPress: (picked: DishDetail) => opened.push(`row:${picked.id}`),
    }),
  );
  await row.press(row.findByLabel("Chicken Rice, S$5.50"));
  assert.deepEqual(opened, ["card:dish-9", "row:dish-9"]);
});

test("a dish close to the diner's palate says Likely a match, out loud too", async () => {
  const dish = dishOf({ id: "dish-3", name: "Laksa" });
  const row = await render(
    createElement(StallMenuDishRow, { dish, onPress: () => undefined, likelyMatch: true }),
  );
  assert.match(row.text(), /LIKELY A MATCH/);
  assert.ok(row.findByLabel(/likely a match for your taste/));
  await cleanup();
  const plain = await render(createElement(StallMenuDishRow, { dish, onPress: () => undefined }));
  assert.doesNotMatch(plain.text(), /LIKELY A MATCH/);
});

test("StallVisitedSheet offers dishes, writes a review without one, and skips", async () => {
  const events: string[] = [];
  const handlers = {
    stallName: "Ah Seng",
    onPickDish: (dish: { id: string }) => events.push(`pick:${dish.id}`),
    onWriteReview: () => events.push("write"),
    onSkip: () => events.push("skip"),
  };
  const withDishes = await render(
    createElement(StallVisitedSheet, {
      ...handlers,
      dishes: [{ id: "d1", name: "Laksa", priceLabel: "S$5.50" }],
    }),
  );
  // The sheet is a modal, which renders in a portal outside the container.
  assert.match(document.body.textContent ?? "", /S\$5\.50/);
  await withDishes.press(withDishes.findByLabel("Review Laksa"));
  await withDishes.press(withDishes.findByText("Skip"));
  await cleanup();

  const empty = await render(createElement(StallVisitedSheet, { ...handlers, dishes: [] }));
  await empty.press(empty.findByText("Write a review"));
  assert.deepEqual(events, ["pick:d1", "skip", "write"]);
});

test("StallReviewCard names the author and dish, and opens each", async () => {
  const opened: string[] = [];
  const view = await render(
    createElement(StallReviewCard, {
      review: {
        id: "d1-r1",
        reviewId: "r1",
        dishId: "d1",
        dishName: "Laksa",
        authorId: "u1",
        authorName: "Mei",
        rating: 5,
        text: "Rich and spicy.",
        createdAt: new Date().toISOString(),
        photos: [],
        merchantReply: { text: "Thank you!", repliedAt: new Date().toISOString() },
      },
      venueId: "v1",
      isOwn: false,
      onOpenAuthor: () => opened.push("author"),
      onOpenDish: () => opened.push("dish"),
      onUpdated: () => undefined,
      onRemoved: () => undefined,
    }),
  );
  assert.match(view.container.textContent ?? "", /Rich and spicy\./);
  assert.match(view.container.textContent ?? "", /Reply from the owner/);
  await view.press(view.findByLabel("Open Laksa"));
  assert.deepEqual(opened, ["dish"]);
  // Someone else's review has a visible "..." to report or block, not only a long-press.
  assert.ok(view.findByLabel("Report or block, review by Mei"));
});

test("Must order uses the dish page's sentence-case chip on menu cards and rows", async () => {
  const dish = dishOf({ mustOrder: true, imageUrl: "https://example.com/laksa.jpg" });
  const card = await render(
    createElement(StallMenuDishCard, { dish, onPress: () => {}, width: 160, isLeftColumn: true }),
  );
  assert.match(card.container.textContent ?? "", /Must order/);
  assert.doesNotMatch(card.container.textContent ?? "", /MUST ORDER/);
  await cleanup();
  const row = await render(createElement(StallMenuDishRow, { dish, onPress: () => {} }));
  assert.match(row.container.textContent ?? "", /Must order/);
  assert.doesNotMatch(row.container.textContent ?? "", /MUST ORDER/);
});

test("a menu with no photos drops the photo area but keeps the Must order chip", async () => {
  const dish = dishOf({ mustOrder: true, imageUrl: "", gallery: [] });
  assert.equal(menuHasPhotos([dish]), false);
  assert.equal(menuHasPhotos([dish, dishOf({ imageUrl: "https://cdn.hungry.sg/a.jpg" })]), true);
  const props = { dish, onPress: () => {}, width: 160, isLeftColumn: true };
  const bare = await render(createElement(StallMenuDishCard, { ...props, showPhotoArea: false }));
  assert.equal(bare.container.querySelector('[aria-label="Laksa, no photo yet"]'), null);
  assert.match(bare.container.textContent ?? "", /Must order/);
  await cleanup();
  const mixed = await render(createElement(StallMenuDishCard, props));
  assert.ok(mixed.container.querySelector('[aria-label="Laksa, no photo yet"]'));
});

test("FoodDirectorySection counts and labels open stalls from their hours", async () => {
  const stall = (id: string, isOpen: boolean, operatingHours: string) =>
    ({
      id,
      name: `Stall ${id}`,
      buildingId: "b1",
      unitNumber: "",
      floor: "",
      isOpen,
      topDishId: "",
      operatingHours,
      deliveryLinks: [],
    }) as VenueSummary;
  const view = await render(
    createElement(FoodDirectorySection, {
      directoryName: "Koufu",
      stalls: [
        stall("a", false, "Daily 24 hours"),
        stall("b", true, "Daily closed"),
        stall("c", true, ""),
      ],
      status: "ready",
      onSelectStall: () => undefined,
    }),
  );
  assert.match(view.text(), /3 stalls · 1 open/);
  // Each stall shows twice (the popular rail and the list); the one without hours says neither.
  assert.equal(view.text().match(/Open now/g)?.length, 2);
  assert.equal(view.text().match(/Closed/g)?.length, 2);
});

test("menu cards and rows strip HTML <p><p> tags and bare price numbers from descriptions", async () => {
  const htmlDish = dishOf({
    id: "dish-html",
    name: "Any 6 Granola Bars",
    description: "<p><p>14.00</p>",
    price: 14,
  });
  const card = await render(
    createElement(StallMenuDishCard, {
      dish: htmlDish,
      width: 160,
      isLeftColumn: true,
      onPress: () => undefined,
    }),
  );
  assert.doesNotMatch(card.text(), /<p>/);
  assert.doesNotMatch(card.text(), /^Any 6 Granola Bars14\.00S\$14\.00$/);
  await cleanup();

  const row = await render(
    createElement(StallMenuDishRow, {
      dish: dishOf({
        id: "dish-row-html",
        name: "Black Sesame Soy Milk",
        description: "<p>Warm black sesame &amp; soy</p>",
        price: 4.7,
      }),
      onPress: () => undefined,
    }),
  );
  assert.doesNotMatch(row.text(), /<p>/);
  assert.match(row.text(), /Warm black sesame & soy/);
});
