import assert from "node:assert/strict";
import test from "node:test";
import { extractMenuSections } from "@/features/detail/menuCategory";
import type { DishDetail } from "@/types/domain";

test("menu sections come strictly from extracted section:<Name> flags, never guessed presets", () => {
  const dishes = [
    { id: "1", name: "Roasted Pepper Burger", availabilityFlags: ["section:Burgers"] },
    { id: "2", name: "Iced Latte", availabilityFlags: ["section:Coffee & Tea"] },
    { id: "3", name: "Truffle Fries", availabilityFlags: ["section:Sides"] },
    { id: "4", name: "Seafood Hor Fun", availabilityFlags: [] },
  ] as unknown as DishDetail[];

  const result = extractMenuSections(dishes);
  assert.equal(result.hasSections, true);
  assert.deepEqual(result.sections, ["Burgers", "Coffee & Tea", "Sides", "Other"]);
  assert.equal(result.sectionByDishId["4"], "Other");
});
