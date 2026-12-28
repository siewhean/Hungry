import assert from "node:assert/strict";
import test from "node:test";

import { loadDishesOfFood } from "@/features/foodRanking/dishesOfFood";
import {
  loadMedalOffer,
  ordinal,
  rankingWithMedal,
  type MedalOffer,
} from "@/features/foodRanking/medalOffer";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { PortfolioDiaryEntry, RankedDish } from "@/lib/services/types";

const ranked = (id: string, place: number, dishId = `dish-${id}`): RankedDish =>
  ({ place, post: { id, dishId }, styleValues: [] }) as unknown as RankedDish;

const offer = (dishes: RankedDish[], dishId = "dish-new"): MedalOffer => ({
  count: 3,
  ranked: dishes,
  dishId,
});
const ids = (dishes: RankedDish[], place: 1 | 2 | 3, dishId?: string) =>
  rankingWithMedal(offer(dishes, dishId), "new", place)?.map((item) => item.postId);

test("a medal takes its place, and the dishes after it move down one", () => {
  const dishes = [ranked("a", 1), ranked("b", 2), ranked("c", 3)];
  assert.deepEqual(ids(dishes, 1), ["new", "a", "b", "c"]);
  assert.deepEqual(ids(dishes, 3), ["a", "b", "new", "c"]);
});

test("a change of mind moves the dish instead of listing it twice", () => {
  assert.deepEqual(ids([ranked("new", 1), ranked("a", 2), ranked("b", 3)], 3), ["a", "b", "new"]);
});

test("an older entry of the same dish makes way", () => {
  assert.deepEqual(ids([ranked("old", 1, "dish-same"), ranked("a", 2)], 1, "dish-same"), [
    "new",
    "a",
  ]);
});

test("a silver or bronze with a better medal still free is not saved", () => {
  assert.equal(ids([], 2), undefined);
  assert.equal(ids([ranked("a", 1)], 3), undefined);
  assert.deepEqual(ids([], 1), ["new"]);
});

test("ordinals read as people say them", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
    "12th",
    "13th",
    "21st",
    "102nd",
    "111th",
  ]);
});

const entry = (id: string, over: Partial<PortfolioDiaryEntry> = {}, dishId = `dish-${id}`) =>
  ({
    post: { id, dishId, createdAt: "2026-12-01T00:00:00Z" },
    visibility: "public",
    dishFoodType: "Laksa",
    pickKinds: [],
    ...over,
  }) as unknown as PortfolioDiaryEntry;

async function withDiary<T>(pages: PortfolioDiaryEntry[][], run: () => Promise<T>) {
  const { foodPortfolio, foodRanking } = getHungryService();
  const { getDiary } = foodPortfolio;
  const { getRanking } = foodRanking;
  let page = 0;
  foodPortfolio.getDiary = async () => pages[page++] ?? [];
  foodRanking.getRanking = async (_userId, foodType) => ({
    foodType,
    dishes: [ranked("a", 1)],
    likeCount: 0,
    viewerHasLiked: false,
  });
  try {
    return { result: await run(), reads: page };
  } finally {
    foodPortfolio.getDiary = getDiary;
    foodRanking.getRanking = getRanking;
  }
}

test("a medal is offered from the third different dish of a food", async () => {
  const third = [entry("new"), entry("a"), entry("b")];
  const { result } = await withDiary([third], () => loadMedalOffer("me", "laksa", "new"));
  assert.equal(result?.count, 3);
  assert.equal(result?.dishId, "dish-new");
  assert.equal(result?.ranked.length, 1);

  const sameDishTwice = [entry("new"), entry("a"), entry("old", {}, "dish-new")];
  const second = await withDiary([sameDishTwice], () => loadMedalOffer("me", "laksa", "new"));
  assert.equal(second.result, null, "the same dish again is not a third one");
  const gone = await withDiary([third], () => loadMedalOffer("me", "laksa", "not-there"));
  assert.equal(gone.result, null);
});

test("your dishes of a food are read page by page, without private ones or other foods", async () => {
  const full = Array.from({ length: 60 }, (_, index) =>
    entry(`n${index}`, { dishFoodType: "Satay" }),
  );
  const rest = [entry("x"), entry("secret", { visibility: "private" })];
  const { result, reads } = await withDiary([full, rest], () => loadDishesOfFood("me", "laksa"));
  assert.deepEqual(
    result.map(({ post }) => post.id),
    ["x"],
  );
  assert.equal(reads, 2);
});
