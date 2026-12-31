import assert from "node:assert/strict";
import test from "node:test";

import { displayDishName } from "./displayDishName";

test("only removes confirmed terminal catalogue identifiers and retains variant names", () => {
  assert.equal(
    displayDishName("Despicable Me 4 - Standard (DM4_05)"),
    "Despicable Me 4 - Standard",
  );
  assert.equal(displayDishName("Hello Kitty - Mini (HK2_Mini_05)"), "Hello Kitty - Mini");
  assert.equal(
    displayDishName("My Melody (Birth Month Series) - Apr (MYMB_04)"),
    "My Melody (Birth Month Series) - Apr",
  );
  assert.equal(displayDishName("Tokidoki (TKDK_Block_03)"), "Tokidoki (Block)");
  for (const name of [
    "Kaya toast (2 pcs)",
    "Chicken rice (Large) (No chilli)",
    "Salad (Dairy-free)",
    "Box (UNKNOWN_05)",
    "A (DM4_01) + B",
    "(DM4_05)",
  ]) {
    assert.equal(displayDishName(name), name);
  }
});
