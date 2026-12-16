import assert from "node:assert/strict";
import test from "node:test";

import {
  CATEGORY_CHIP_IDS,
  dishMeetsDietaryNeeds,
  HOME_INTENT_CHIPS,
  isHalalDish,
  isHomeChipNarrowing,
  isHomeFilterOn,
  matchesHomeChip,
  matchesHomeChips,
  type HomeChipId,
} from "./homeChipFilter";
import type { DishDetail } from "@/types/domain";

function dish(overrides: Partial<DishDetail> = {}): DishDetail {
  return {
    id: "d1",
    name: "Plain dish",
    venueId: "v1",
    venueName: "Stall",
    price: 6,
    priceRange: "",
    dietaryFlags: [],
    tasteTags: [],
    tasteVector: { sweet: 5, spicy: 2, sour: 5, salty: 5, rich: 5, aromatic: 5 },
    availabilityFlags: [],
    ...overrides,
  } as DishDetail;
}

const noNeeds = { dietaryPreferences: [] };

test("every chip on the Home row has a rule here (no chip silently keeps everything)", () => {
  const ids: HomeChipId[] = ["dietary", ...HOME_INTENT_CHIPS.map((chip) => chip.id)];
  assert.deepEqual([...ids].sort(), [
    "breakfast",
    "cheap",
    "dessert",
    "dietary",
    "drinks",
    "halal",
    "late",
    "noodles",
    "rice",
    "soup",
    "spicy",
    "vegetarian",
    "western",
  ]);
  // Each chip turns away a dish that has nothing to do with it.
  const unrelated = dish({ name: "Plain dish", price: 0 });
  const context = { dietaryPreferences: ["halal"], venueHours: "10:00-18:00" };
  for (const id of ids) {
    assert.equal(matchesHomeChip(id, unrelated, context), false, `${id} keeps an unrelated dish`);
  }
});

test("Dietary needs keeps only dishes that meet every saved need", () => {
  const halal = { dietaryPreferences: ["halal"] };
  assert.equal(matchesHomeChip("dietary", dish({ dietaryFlags: ["halal"] }), halal), true);
  assert.equal(matchesHomeChip("dietary", dish({ halalStatus: "yes" }), halal), true);
  assert.equal(matchesHomeChip("dietary", dish(), halal), false);
  // A card with no dish behind it promises nothing.
  assert.equal(matchesHomeChip("dietary", undefined, halal), false);
  const both = { dietaryPreferences: ["halal", "nut_free"] };
  assert.equal(matchesHomeChip("dietary", dish({ dietaryFlags: ["halal"] }), both), false);
  assert.equal(
    matchesHomeChip("dietary", dish({ dietaryFlags: ["halal", "nut_free"] }), both),
    true,
  );
});

test("a stricter tag meets a need: vegan is vegetarian, halal and vegetarian have no pork", () => {
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["vegan"] }, ["vegetarian"]), true);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["vegetarian"] }, ["vegan"]), false);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["halal"] }, ["pork_free"]), true);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["vegetarian"] }, ["pork_free"]), true);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["vegetarian"] }, ["pescatarian"]), true);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: ["vegan"] }, ["dairy_free"]), true);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: [] }, ["keto"]), false);
  assert.equal(dishMeetsDietaryNeeds({ dietaryFlags: [] }, []), true);
});

test("halal is the dish page's answer first: a 'no' beats the tag", () => {
  assert.equal(isHalalDish({ dietaryFlags: [], halalStatus: "yes" }), true);
  assert.equal(isHalalDish({ dietaryFlags: ["halal"] }), true);
  assert.equal(isHalalDish({ dietaryFlags: ["halal"], halalStatus: "no" }), false);
  assert.equal(isHalalDish({ dietaryFlags: [], halalStatus: "unknown" }), false);
});

test("Halal keeps structured halal dishes only, never a name that says halal", () => {
  assert.equal(matchesHomeChip("halal", dish({ dietaryFlags: ["halal"] }), noNeeds), true);
  assert.equal(matchesHomeChip("halal", dish({ name: "Non-halal pork rice" }), noNeeds), false);
});

test("Spicy keeps a hot dish or one described as spicy", () => {
  const hot = dish({ tasteVector: { ...dish().tasteVector, spicy: 7 } });
  assert.equal(matchesHomeChip("spicy", hot, noNeeds), true);
  assert.equal(matchesHomeChip("spicy", dish({ tasteTags: ["spicy"] }), noNeeds), true);
  assert.equal(matchesHomeChip("spicy", dish(), noNeeds), false);
});

test("Late night keeps dishes from stalls open past 22:00", () => {
  assert.equal(
    matchesHomeChip("late", dish(), { dietaryPreferences: [], venueHours: "18:00-02:00" }),
    true,
  );
  assert.equal(
    matchesHomeChip("late", dish(), { dietaryPreferences: [], venueHours: "08:00-15:00" }),
    false,
  );
});

test("Under S$5 keeps priced dishes below five dollars", () => {
  assert.equal(matchesHomeChip("cheap", dish({ price: 4.5 }), noNeeds), true);
  assert.equal(matchesHomeChip("cheap", dish({ price: 5 }), noNeeds), false);
  assert.equal(matchesHomeChip("cheap", dish({ price: 0 }), noNeeds), false);
});

test("Vegetarian keeps vegetarian or vegan food, not drinks and not a name alone", () => {
  assert.equal(
    matchesHomeChip("vegetarian", dish({ dietaryFlags: ["vegetarian"] }), noNeeds),
    true,
  );
  assert.equal(matchesHomeChip("vegetarian", dish({ dietaryFlags: ["vegan"] }), noNeeds), true);
  assert.equal(
    matchesHomeChip("vegetarian", dish({ name: "Vegetarian bee hoon" }), noNeeds),
    false,
  );
  assert.equal(
    matchesHomeChip(
      "vegetarian",
      dish({ dietaryFlags: ["vegetarian"], foodTypeTag: "Coffee" }),
      noNeeds,
    ),
    false,
  );
});

test("each kind chip keeps dishes its kind names", () => {
  const named: Record<(typeof CATEGORY_CHIP_IDS)[number], string> = {
    noodles: "Fishball noodles",
    rice: "Chicken rice",
    soup: "Fish soup",
    dessert: "Chendol",
    drinks: "Kopi",
    breakfast: "Kaya toast",
    western: "Cheese burger",
  };
  for (const id of CATEGORY_CHIP_IDS) {
    assert.equal(matchesHomeChip(id, dish({ name: named[id] }), noNeeds), true, id);
  }
  // The card's own words count too (a stall name, a caption).
  assert.equal(matchesHomeChip("noodles", dish(), { ...noNeeds, textParts: ["Mee pok"] }), true);
});

test("chips combine: Dietary needs alone, with another chip, and with Vegetarian", () => {
  const halalNeeds = { dietaryPreferences: ["halal"] };
  const halalCheap = dish({ dietaryFlags: ["halal"], price: 4 });
  const halalDear = dish({ dietaryFlags: ["halal"], price: 9 });
  const porkCheap = dish({ price: 4 });
  assert.equal(matchesHomeChips(["dietary"], halalDear, halalNeeds), true);
  assert.equal(matchesHomeChips(["dietary"], porkCheap, halalNeeds), false);
  assert.equal(matchesHomeChips(["dietary", "cheap"], halalCheap, halalNeeds), true);
  assert.equal(matchesHomeChips(["dietary", "cheap"], halalDear, halalNeeds), false);
  assert.equal(matchesHomeChips(["dietary", "cheap"], porkCheap, halalNeeds), false);
  const halalVeg = dish({ dietaryFlags: ["halal", "vegetarian"] });
  assert.equal(matchesHomeChips(["dietary", "vegetarian"], halalVeg, halalNeeds), true);
  assert.equal(matchesHomeChips(["dietary", "vegetarian"], halalDear, halalNeeds), false);
  assert.equal(matchesHomeChips([], porkCheap, halalNeeds), true);
});

test("Dietary needs alone filters without narrowing; any other chip narrows", () => {
  assert.equal(isHomeFilterOn([]), false);
  assert.equal(isHomeFilterOn(["dietary"]), true);
  assert.equal(isHomeChipNarrowing(["dietary"]), false);
  assert.equal(isHomeChipNarrowing(["dietary", "spicy"]), true);
  assert.equal(isHomeChipNarrowing(["vegetarian"]), true);
});
