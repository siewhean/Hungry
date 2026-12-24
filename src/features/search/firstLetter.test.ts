import assert from "node:assert/strict";
import test from "node:test";

import {
  FIRST_LETTER_TREAT_EVERY,
  narrowFirstLetter,
  orderMealsFirst,
  readsFirstLetter,
} from "@/features/search/firstLetter";
import { readsTypeaheadPages } from "@/features/search/useTypeaheadMatches";
import type { CatalogRawDishCard } from "@/lib/services/catalog";
import { getCatalogRawService } from "@/lib/services/serviceProvider";

const card = (name: string, extra: Partial<CatalogRawDishCard> = {}) =>
  ({
    id: name,
    venueId: `stall-${name}`,
    name,
    venueName: "Ah Seng Stall",
    cuisineTags: [],
    dietaryFlags: [],
    sectionTags: [],
    ...extra,
  }) as CatalogRawDishCard;

test("one or two letters go to the first-letter read; three and more to the full searches", () => {
  assert.equal(readsFirstLetter(""), false);
  assert.equal(readsFirstLetter("  "), false);
  assert.equal(readsFirstLetter("k"), true);
  assert.equal(readsFirstLetter(" ch "), true);
  assert.equal(readsFirstLetter("chi"), false);
  // Every length is answered by exactly one of the two reads.
  for (const text of ["c", "ch", "chi", "chicken"]) {
    assert.notEqual(readsFirstLetter(text), readsTypeaheadPages(text), text);
  }
});

test("meals come first; breads, snacks, desserts and drinks only now and then", () => {
  const cards = [
    card("Kopi O"),
    card("Kaya Toast"),
    card("Chicken Rice"),
    card("Char Kway Teow"),
    card("Chendol"),
    card("Curry Chicken Noodles"),
    card("Claypot Rice"),
    card("Chilli Crab"),
    card("Carrot Cake"),
    card("Cheese Prata", { foodCategory: "Prata" }),
  ];
  const ordered = orderMealsFirst(cards).map((item) => item.name);
  assert.deepEqual(ordered.slice(0, FIRST_LETTER_TREAT_EVERY), [
    "Chicken Rice",
    "Char Kway Teow",
    "Curry Chicken Noodles",
    "Claypot Rice",
    "Chilli Crab",
    "Carrot Cake",
  ]);
  // One treat after six meals, in the order the server ranked them, then the remaining meals and
  // treats.
  assert.equal(ordered[FIRST_LETTER_TREAT_EVERY], "Kopi O");
  assert.deepEqual(ordered.slice(FIRST_LETTER_TREAT_EVERY + 1), [
    "Cheese Prata",
    "Kaya Toast",
    "Chendol",
  ]);
  assert.equal(ordered.length, cards.length);
});

test("the labelled food group and the stall's brand count, as on Home", () => {
  const ordered = orderMealsFirst([
    card("Kueh Salat", { foodCategory: "Bakery & Desserts" }),
    card("Kiwi Yakult", { venueName: "LiHO" }),
    card("Kampong Fried Rice"),
  ]).map((item) => item.name);
  assert.deepEqual(ordered, ["Kampong Fried Rice", "Kueh Salat", "Kiwi Yakult"]);
});

test("only treats: they are all shown, in the server's order", () => {
  const ordered = orderMealsFirst([card("Kopi"), card("Kaya Toast")]).map((item) => item.name);
  assert.deepEqual(ordered, ["Kopi", "Kaya Toast"]);
});

test("an answer for one letter narrows to the rows that still fit two", () => {
  const narrowed = narrowFirstLetter(
    {
      dishes: [card("Chicken Rice"), card("Carrot Cake"), card("char siew")],
      stalls: [
        { id: "s1", name: "Chang Ji" },
        { id: "s2", name: "Coffee Hub" },
      ] as never,
    },
    "CH",
  );
  assert.deepEqual(
    narrowed.dishes.map((item) => item.name),
    ["Chicken Rice", "char siew"],
  );
  assert.deepEqual(
    narrowed.stalls.map((item) => item.name),
    ["Chang Ji"],
  );
});

test("the local catalogue answers the first-letter read like the server: names that start with the letters, one dish per stall", async () => {
  const service = getCatalogRawService();
  for (const prefix of ["c", "k", "ch"]) {
    const answer = await service.listFirstLetter({ prefix, dishLimit: 12, stallLimit: 3 });
    assert.ok(answer, prefix);
    assert.equal(answer.basis, "popular");
    assert.ok(answer.dishes.length <= 12 + 2, prefix);
    assert.ok(answer.stalls.length <= 3, prefix);
    for (const dish of answer.dishes) assert.ok(dish.name.toLowerCase().startsWith(prefix));
    for (const stall of answer.stalls) assert.ok(stall.name.toLowerCase().startsWith(prefix));
    const stalls = answer.dishes.map((dish) => dish.venueId);
    assert.equal(new Set(stalls).size, stalls.length, `one dish per stall for ${prefix}`);
  }
  assert.equal(
    await service.listFirstLetter({ prefix: "chi" }),
    null,
    "three letters: not this read",
  );
});
