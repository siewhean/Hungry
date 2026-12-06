import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { RECENT_SHOWN_LIMIT, VISIT_GAP_MS } from "@/features/discover/homeVariety";
import { useHomeVarietyStore } from "./useHomeVarietyStore";

beforeEach(() => {
  useHomeVarietyStore.setState({ seed: 7, avoidIds: [], recentShownIds: [], lastSeenAt: 1_000 });
});

test("a quick return keeps the seed, so the cards do not move", () => {
  useHomeVarietyStore.getState().beginVisit(1_000 + VISIT_GAP_MS);
  assert.equal(useHomeVarietyStore.getState().seed, 7);
});

test("a return after a long gap deals a new seed and avoids what was shown", () => {
  useHomeVarietyStore.getState().recordShown(["a", "b"]);
  useHomeVarietyStore.getState().beginVisit(1_000 + VISIT_GAP_MS + 1);
  const state = useHomeVarietyStore.getState();
  assert.notEqual(state.seed, 0);
  assert.deepEqual(state.avoidIds, ["a", "b"]);
  assert.equal(state.lastSeenAt, 1_000 + VISIT_GAP_MS + 1);
});

test("recording what is on screen does not change this visit's avoid list", () => {
  useHomeVarietyStore.getState().recordShown(["a"]);
  useHomeVarietyStore.getState().recordShown(["b", "a"]);
  const state = useHomeVarietyStore.getState();
  assert.deepEqual(state.recentShownIds, ["b", "a"]);
  assert.deepEqual(state.avoidIds, []);
});

test("recording the same dishes again changes nothing", () => {
  useHomeVarietyStore.getState().recordShown(["a", "b"]);
  const before = useHomeVarietyStore.getState().recentShownIds;
  useHomeVarietyStore.getState().recordShown(["a", "b"]);
  assert.equal(useHomeVarietyStore.getState().recentShownIds, before);
  useHomeVarietyStore.getState().recordShown([]);
  assert.equal(useHomeVarietyStore.getState().recentShownIds, before);
});

test("a pull to refresh deals again and pushes back what was just shown", () => {
  useHomeVarietyStore.getState().recordShown(["a", "b"]);
  useHomeVarietyStore.getState().reshuffle();
  const state = useHomeVarietyStore.getState();
  assert.deepEqual(state.avoidIds, ["a", "b"]);
  assert.notEqual(state.seed, 0);
});

test("only the latest dishes are remembered", () => {
  const many = Array.from({ length: RECENT_SHOWN_LIMIT + 5 }, (_, index) => `d${index}`);
  useHomeVarietyStore.getState().recordShown(many);
  assert.equal(useHomeVarietyStore.getState().recentShownIds.length, RECENT_SHOWN_LIMIT);
});
