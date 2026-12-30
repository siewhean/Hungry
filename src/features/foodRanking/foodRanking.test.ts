// The food ranking rules (foodRanking): the names on a page, which foods are still to rank, and
// what each view of a food shows.

import assert from "node:assert/strict";
import test from "node:test";

import {
  foodWords,
  locationGroups,
  meanScore,
  moveInOrder,
  rankedDishName,
  rankingSummary,
  rankingTitle,
  recommendedGroups,
  sameFood,
  shortName,
  styleGroups,
  styleLine,
  toggleInOrder,
  unrankedFoods,
  type RankingGroup,
} from "@/features/foodRanking/foodRanking";
import type {
  Bite,
  FoodRankingStyle,
  PortfolioDiaryEntry,
  RankedDish,
  RankedFood,
} from "@/lib/services/types";

const post = (id: string, dishName = "Laksa") =>
  ({ id, dishName, venueName: `Stall ${id}`, buildingName: "Maxwell" }) as Bite;
const dish = (id: string, place: number, rest: Partial<RankedDish> = {}): RankedDish => ({
  place,
  post: post(id),
  styleValues: [],
  ...rest,
});
const food = (foodType: string): RankedFood => ({
  foodType,
  top: [{ place: 1, post: post("a") }],
  dishCount: 1,
  likeCount: 0,
  viewerHasLiked: false,
});
const shape = (groups: RankingGroup[]) =>
  groups.map(({ title, dishes }) => [title, dishes.map(({ dish: d, rank }) => [d.post.id, rank])]);

test("the title names the owner in one line, or you, and never shows an empty name", () => {
  assert.equal(rankingTitle("Sarah", false), "Sarah's Food Portfolio");
  assert.equal(rankingTitle("Sarah L", false), "Sarah's Food Portfolio");
  assert.equal(rankingTitle("Sarah", true), "My Food Portfolio");
  assert.equal(rankingTitle("  ", false), "Food Portfolio");
  assert.equal(rankingTitle(undefined, false, "Laksa"), "Laksa");
  assert.equal(rankingTitle("Sarah", false, "Laksa"), "Sarah's Laksa");
  assert.equal(shortName("Siew Hean"), "Siew Hean");
  assert.equal(shortName("Alexandra Montgomery"), "Alexandra");
  assert.equal(shortName("L"), "L", "a name that is one letter stays");
});

test("foods match whatever their case or spaces; one food and several are counted in words", () => {
  assert.equal(foodWords(" Chicken Rice "), "chicken rice");
  assert.ok(sameFood("Laksa", " laksa"));
  assert.equal(sameFood(undefined, undefined), false);
  assert.equal(rankingSummary([]), null);
  assert.equal(rankingSummary([food("Laksa")]), "1 food ranked");
  assert.equal(rankingSummary([food("Laksa"), food("Satay")]), "2 foods ranked");
});

test("inside a ranking a dish goes by its stall, unless its own name says more", () => {
  assert.deepEqual(rankedDishName(post("a"), "laksa"), { title: "Stall a", place: "Maxwell" });
  assert.deepEqual(rankedDishName(post("a", "Dry laksa"), "Laksa"), {
    title: "Dry laksa",
    place: "Stall a",
  });
  assert.deepEqual(rankedDishName({ dishName: "", venueName: "", buildingName: "" }, "Laksa"), {
    title: "Dish",
    place: undefined,
  });
});

test("still to rank: public dishes of foods with no ranking, most posted first", () => {
  const entry = (
    id: string,
    dishFoodType?: string,
    visibility: PortfolioDiaryEntry["visibility"] = "public",
  ): PortfolioDiaryEntry => ({ post: post(id), visibility, dishFoodType, pickKinds: [] });
  const left = unrankedFoods(
    [
      entry("a", "Satay"),
      entry("b", "Laksa"),
      entry("c", "Rojak"),
      entry("d", "rojak"),
      entry("e", "Popiah", "private"),
      entry("g", "Popiah", "followers"),
      entry("f"),
    ],
    [food("laksa")],
  );
  assert.deepEqual(
    left.map(({ foodType, entries }) => [foodType, entries.length]),
    [
      ["Rojak", 2],
      ["Satay", 1],
    ],
  );
});

test("Recommended uses the owner's advice, and counts medals without advice as Must try", () => {
  const groups = recommendedGroups([
    dish("a", 1),
    dish("b", 2, { advice: "if_nearby" }),
    dish("c", 3, { advice: "worth_a_trip" }),
    dish("d", 4),
    dish("e", 5, { advice: "must_try" }),
  ]);
  assert.deepEqual(shape(groups), [
    [
      "Must try",
      [
        ["a", 1],
        ["e", 5],
      ],
    ],
    ["Worth a trip", [["c", 3]]],
    ["Good if you're nearby", [["b", 2]]],
    ["Also ranked", [["d", 4]]],
  ]);
});

test("By location gives each area its own medals, nearest first once distance is known", () => {
  const dishes = [
    dish("a", 1, { area: "Katong" }),
    dish("b", 2, { area: "Rochor" }),
    dish("c", 3, { area: "katong" }),
    dish("d", 4),
  ];
  assert.deepEqual(shape(locationGroups(dishes, () => undefined)), [
    [
      "Katong",
      [
        ["a", 1],
        ["c", 2],
      ],
    ],
    ["Rochor", [["b", 1]]],
    ["Maxwell", [["d", 1]]],
  ]);
  const near = locationGroups(dishes, ({ post: { id } }) => (id === "b" ? 200 : 900));
  assert.equal(near[0].title, "Rochor");
  assert.equal(near[0].subtitle, "Nearest to you");
  assert.equal(near[1].subtitle, undefined);
});

test("a style that is scored puts the highest mean first and lists what is not scored", () => {
  const style: FoodRankingStyle = {
    id: "s",
    name: "Spice",
    method: "score",
    labels: ["Heat", "Value"],
  };
  const scored = (id: string, place: number, scores: number[]) =>
    dish(id, place, { styleValues: [{ styleId: "s", scores }] });
  assert.equal(meanScore([4, 0]), 4, "a label added later does not pull the mean down");
  assert.equal(meanScore([0, 0]), undefined);
  assert.deepEqual(
    shape(styleGroups([scored("a", 1, [2, 2]), dish("b", 2), scored("c", 3, [5, 4])], style)),
    [
      [
        undefined,
        [
          ["c", 1],
          ["a", 2],
        ],
      ],
      ["Not scored yet", [["b", undefined]]],
    ],
  );
  assert.equal(styleLine(style), "Scored on Heat and Value");
});

test("a style placed by hand keeps its own order; groups keep the order of their names", () => {
  const order: FoodRankingStyle = { id: "s", name: "Mine", method: "order", labels: [] };
  const placed = (id: string, place: number, position: number) =>
    dish(id, place, { styleValues: [{ styleId: "s", position }] });
  assert.deepEqual(
    shape(styleGroups([placed("a", 1, 2), placed("b", 2, 1), dish("c", 3)], order)),
    [
      [
        undefined,
        [
          ["b", 1],
          ["a", 2],
        ],
      ],
      ["Not placed yet", [["c", undefined]]],
    ],
  );
  assert.equal(styleLine(order), "Placed by hand");

  const groups: FoodRankingStyle = {
    id: "s",
    name: "When",
    method: "groups",
    labels: ["Lunch", "Supper"],
  };
  const inGroup = (id: string, place: number, group: number) =>
    dish(id, place, { styleValues: [{ styleId: "s", group }] });
  assert.deepEqual(
    shape(styleGroups([inGroup("a", 1, 1), inGroup("b", 2, 0), dish("c", 3)], groups)),
    [
      ["Lunch", [["b", undefined]]],
      ["Supper", [["a", undefined]]],
      ["Not sorted yet", [["c", undefined]]],
    ],
  );
  assert.equal(styleLine(groups), "Sorted into Lunch and Supper");
});

test("tapping adds a dish last or takes it out, and moving stops at either end", () => {
  assert.deepEqual(toggleInOrder(["a"], "b"), ["a", "b"]);
  assert.deepEqual(toggleInOrder(["a", "b", "c"], "a"), ["b", "c"]);
  assert.deepEqual(moveInOrder(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveInOrder(["a", "b"], "a", -1), ["a", "b"]);
  assert.deepEqual(moveInOrder(["a", "b"], "z", 1), ["a", "b"]);
});

test("a dish hidden from the viewer leaves its place empty in a style placed by hand", () => {
  const style = { id: "s", name: "Mine", method: "order" as const, labels: [] };
  const groups = styleGroups(
    [
      dish("b", 1, { styleValues: [{ styleId: "s", position: 3 }] }),
      dish("c", 2, { styleValues: [{ styleId: "s", position: 2 }] }),
    ],
    style,
  );
  assert.deepEqual(
    groups[0].dishes.map(({ dish: { post }, rank }) => [post.id, rank]),
    [
      ["c", 2],
      ["b", 3],
    ],
  );
});

test("a dish in a group its style no longer has shows as not sorted", () => {
  const style = { id: "s", name: "When", method: "groups" as const, labels: ["Cold"] };
  const [left] = styleGroups([dish("a", 1, { styleValues: [{ styleId: "s", group: 1 }] })], style);
  assert.equal(left.id, "left");
  assert.equal(left.dishes.length, 1);
});
