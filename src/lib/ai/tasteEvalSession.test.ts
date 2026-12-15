import assert from "node:assert/strict";
import test from "node:test";

import { getLiveEvalDeck } from "./liveEvalDeck";
import { getDefaultBlindControlSlots, TasteEvalSessionController } from "./tasteEvalSession";
import { persistTasteEvalSession } from "./tasteEvalStorage";

test("the evaluation deck has distinct dishes and three late control slots", () => {
  const catalogue = getLiveEvalDeck();
  assert.ok(catalogue.length >= 50);
  assert.equal(new Set(catalogue.map(({ id }) => id)).size, catalogue.length);
  assert.deepEqual(getDefaultBlindControlSlots(30), [23, 26, 29]);
  assert.deepEqual(getDefaultBlindControlSlots(50), [39, 44, 48]);
});

test("a test session records a decision against the displayed dish", () => {
  const session = new TasteEvalSessionController({
    catalog: getLiveEvalDeck(),
    dietaryFlags: [],
    rng: () => 0.5,
  });
  const first = session.getCurrentQuestion();
  assert.ok(first.selection);
  const decision = session.submitAction("like", () => 0.5);
  assert.equal(decision?.questionIndex, 1);
  assert.equal(decision?.dishId, first.selection.dish.id);
  assert.equal(session.getEvents().length, 1);
});

test("an evaluation without a backend cannot report a remote save", async () => {
  const session = new TasteEvalSessionController({ catalog: getLiveEvalDeck(), dietaryFlags: [] });
  const result = await persistTasteEvalSession({
    participantLabel: "",
    dietaryFlags: [],
    statedCravings: [],
    events: [],
    summary: session.buildPalateReveal(),
    perceivedTailoringScore: null,
    offTargetDishIds: [],
  });
  assert.equal(result.savedToRemote, false);
  assert.equal(result.sessionId, null);
});
