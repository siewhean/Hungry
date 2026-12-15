import assert from "node:assert/strict";
import test from "node:test";

import {
  FOOD_GROUP_NAMES,
  FOOD_TYPE_GROUPS,
  foodGroupOf,
  foodTypesInGroup,
  isFoodGroup,
} from "@/features/search/foodTypeGroups";

test("each dish type sits in exactly one food group", () => {
  const seen = new Map<string, string>();
  for (const { group, types } of FOOD_TYPE_GROUPS) {
    for (const type of types) {
      assert.equal(seen.get(type.toLowerCase()), undefined, `${type} is listed twice`);
      seen.set(type.toLowerCase(), group);
    }
  }
  assert.ok(FOOD_GROUP_NAMES.includes("Rice") && FOOD_GROUP_NAMES.includes("Noodles"));
});

test("a type maps to its group, and a group lists its types", () => {
  assert.equal(foodGroupOf("Chicken Rice"), "Rice");
  assert.equal(foodGroupOf("laksa"), "Noodles");
  assert.equal(foodGroupOf("Something New"), null);
  assert.ok(foodTypesInGroup("Rice").includes("Chicken Rice"));
  assert.deepEqual(foodTypesInGroup("Unknown"), []);
  assert.ok(isFoodGroup("drinks"));
  assert.equal(isFoodGroup("Chicken Rice"), false);
});
