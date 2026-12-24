import assert from "node:assert/strict";
import test from "node:test";

import { dishes } from "@/lib/services/mock/data";
import type { DietaryFlag } from "@/types/domain";
import {
  adaptiveStateToTasteVector,
  createInitialAdaptiveState,
  DEFAULT_ADAPTIVE_CONFIG,
  selectNextAdaptiveDish,
  updateAdaptiveState,
} from "./adaptiveTasteEngine";

const CONFIG = { ...DEFAULT_ADAPTIVE_CONFIG, totalQuestions: 10 };
const fixture = dishes[0];

test("the ten-card quiz never repeats a dish or includes one without the required dietary flag", () => {
  const flags: DietaryFlag[] = ["halal"];
  const eligibleDishes = dishes.slice(0, 10).map((dish) => ({ ...dish, dietaryFlags: flags }));
  const excludedDish = { ...fixture, id: "dietary-excluded", dietaryFlags: [] };
  const pool = [excludedDish, ...eligibleDishes];
  let state = createInitialAdaptiveState(undefined, CONFIG);
  for (let questionIndex = 1; questionIndex <= 10; questionIndex += 1) {
    const pick = selectNextAdaptiveDish(pool, state, flags, questionIndex, { config: CONFIG });
    assert.ok(pick);
    assert.ok(pick.dish.dietaryFlags.includes("halal"));
    assert.ok(!state.seenDishIds.includes(pick.dish.id));
    state = updateAdaptiveState(
      state,
      pick.dish,
      "like",
      {
        questionIndex,
        phase: pick.phase,
      },
      CONFIG,
    );
  }
  assert.equal(state.seenDishIds.length, 10);
  assert.equal(selectNextAdaptiveDish(pool, state, flags, 11, { config: CONFIG }), null);
});

test("skipping records the card without training the palate", () => {
  const initial = createInitialAdaptiveState(undefined, CONFIG);
  const state = updateAdaptiveState(
    initial,
    fixture,
    "skip",
    {
      questionIndex: 1,
      phase: "explore",
    },
    CONFIG,
  );
  assert.deepEqual(state.seenDishIds, [fixture.id]);
  assert.deepEqual(state.weights, initial.weights);
  assert.deepEqual(state.precisions, initial.precisions);
  assert.equal(state.updateCount, 0);
});

test("liking high-spice dishes and disliking mild dishes moves the learned palate toward spice", () => {
  const initial = createInitialAdaptiveState(undefined, CONFIG);
  const spicy = { ...fixture, tasteVector: { ...fixture.tasteVector, spicy: 9 } };
  const mild = { ...fixture, tasteVector: { ...fixture.tasteVector, spicy: 1 } };
  let state = initial;
  for (let index = 0; index < 5; index += 1) {
    state = updateAdaptiveState(
      state,
      { ...spicy, id: `hot-${index}` },
      "like",
      {
        questionIndex: index * 2 + 1,
        phase: "explore",
      },
      CONFIG,
    );
    state = updateAdaptiveState(
      state,
      { ...mild, id: `mild-${index}` },
      "dislike",
      {
        questionIndex: index * 2 + 2,
        phase: "refine",
      },
      CONFIG,
    );
  }
  assert.ok(adaptiveStateToTasteVector(state).spicy > adaptiveStateToTasteVector(initial).spicy);
  assert.equal(state.updateCount, 10);
});
