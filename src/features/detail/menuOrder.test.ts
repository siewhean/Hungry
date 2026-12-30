import assert from "node:assert/strict";
import test from "node:test";

import { dishes as mockDishes } from "@/lib/services/mock/data";
import type { DishDetail } from "@/types/domain";
import {
  INITIAL_PINNED_MENU_BROWSE_STATE,
  chunkMenuGridRows,
  groupVisibleMenuSections,
  mergeStableMenuOrder,
} from "./menuOrder";

function makeDish(id: string, name: string): DishDetail {
  return {
    ...mockDishes[0],
    id,
    name,
  };
}

test("mergeStableMenuOrder keeps already-rendered page 1 cards fixed when page 2 arrives", () => {
  const page1 = [makeDish("d2", "Mango Soy"), makeDish("d1", "Zebra Soy")];
  const sortedPage1 = [...page1].sort((a, b) => a.name.localeCompare(b.name));
  const initial = mergeStableMenuOrder(
    page1,
    sortedPage1,
    INITIAL_PINNED_MENU_BROWSE_STATE,
    "venue-1|All Dishes|||",
    false,
    false,
  );
  assert.deepEqual(
    initial.ordered.map((d) => d.id),
    ["d2", "d1"],
  );

  // Page 2 brings a dish that sorts alphabetically ahead of everything on Page 1 and adds a photo.
  const page2Dish = makeDish("d0", "AAA First Item");
  const allDishes = [...page1, page2Dish];
  const reSorted = [...allDishes].sort((a, b) => a.name.localeCompare(b.name));
  const afterScroll = mergeStableMenuOrder(
    allDishes,
    reSorted,
    initial.nextPinned,
    "venue-1|All Dishes|||",
    true,
    true,
  );
  // Existing page 1 order stays pinned; new dish appends strictly after page 1.
  assert.deepEqual(
    afterScroll.ordered.map((d) => d.id),
    ["d2", "d1", "d0"],
  );
  assert.equal(afterScroll.showMenuPhotos, false);
  assert.equal(afterScroll.showMenuSections, false);

  // Changing the browse key (e.g. selecting a category or searching) resets the locked order.
  const filtered = mergeStableMenuOrder(
    allDishes,
    reSorted,
    afterScroll.nextPinned,
    "venue-1|All Dishes||aaa|",
    true,
    true,
  );
  assert.deepEqual(
    filtered.ordered.map((d) => d.id),
    ["d0", "d2", "d1"],
  );
  assert.equal(filtered.showMenuPhotos, true);
});

test("groupVisibleMenuSections keeps contiguous runs and chunkMenuGridRows pairs columns", () => {
  const sample = [
    makeDish("a", "Soy A"),
    makeDish("b", "Soy B"),
    makeDish("c", "Bun C"),
    makeDish("d", "Soy D"),
  ];
  const groups = groupVisibleMenuSections(sample, {
    a: "Drinks",
    b: "Drinks",
    c: "Buns",
    d: "Drinks",
  });
  assert.deepEqual(
    groups?.map((g) => ({ title: g.title, ids: g.items.map((d) => d.id) })),
    [
      { title: "Drinks", ids: ["a", "b"] },
      { title: "Buns", ids: ["c"] },
      { title: "Drinks", ids: ["d"] },
    ],
  );
  assert.deepEqual(
    chunkMenuGridRows(sample.slice(0, 3), 2).map((row) => row.map((d) => d.id)),
    [["a", "b"], ["c"]],
  );
});

test("a section's heading shows once on the first page, and says More when it comes back", () => {
  const sections: Record<string, string> = {
    pick: "Drinks",
    rice: "Mains",
    tea: "Drinks",
    mee: "Mains",
    kopi: "Drinks",
    pau: "Snacks",
  };
  const make = (ids: string[]) => ids.map((id) => makeDish(id, id));
  const headings = (dishes: DishDetail[]) =>
    groupVisibleMenuSections(dishes, sections)?.map((g) => [g.heading, g.items.map((d) => d.id)]);
  // The stall's pick sorts first, ahead of its own section.
  const page1 = make(["pick", "rice", "tea"]);
  const first = mergeStableMenuOrder(
    page1,
    page1,
    INITIAL_PINNED_MENU_BROWSE_STATE,
    "k",
    true,
    true,
    sections,
  );
  assert.deepEqual(headings(first.ordered), [
    ["Drinks", ["pick", "tea"]],
    ["Mains", ["rice"]],
  ]);
  // The next page adds to the last section shown, and nothing above it moves.
  const all = make(["pick", "kopi", "rice", "tea", "pau", "mee"]);
  const next = mergeStableMenuOrder(all, all, first.nextPinned, "k", true, true, sections);
  assert.deepEqual(headings(next.ordered), [
    ["Drinks", ["pick", "tea"]],
    ["Mains", ["rice", "mee"]],
    ["More Drinks", ["kopi"]],
    ["Snacks", ["pau"]],
  ]);
});
