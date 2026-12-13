import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

import { useSearchStore } from "./useSearchStore";
import { POPULAR_SUGGESTIONS_KEY, useSuggestionMemoryStore } from "./useSuggestionMemoryStore";
import { useUIStore } from "./useUIStore";

beforeEach(() => {
  useSuggestionMemoryStore.getState().clear();
  useUIStore.setState({ allowSearchHistory: true });
});

test("remember keeps the server's answer under the normalised text", () => {
  useSuggestionMemoryStore
    .getState()
    .remember("  Chick ", [{ kind: "food_type", label: "Chicken Rice" }]);
  const answer = useSuggestionMemoryStore.getState().answers.chick;
  assert.deepEqual(answer?.items, [{ kind: "food_type", label: "Chicken Rice" }]);
  assert.equal(answer?.complete, true);
});

test("clearing search history (or signing out) forgets the typed texts too", () => {
  useSuggestionMemoryStore.getState().remember("lak", [{ kind: "food_type", label: "Laksa" }]);
  useSearchStore.getState().clearSearchHistory();
  assert.deepEqual(useSuggestionMemoryStore.getState().answers, {});
  useSuggestionMemoryStore.getState().remember("lak", [{ kind: "food_type", label: "Laksa" }]);
  useSearchStore.getState().clearSearchState();
  assert.deepEqual(useSuggestionMemoryStore.getState().answers, {});
});

test("with search history off only the popular list is written to the phone", () => {
  const { remember } = useSuggestionMemoryStore.getState();
  remember(POPULAR_SUGGESTIONS_KEY, [{ kind: "food_type", label: "Laksa" }]);
  remember("lak", [{ kind: "food_type", label: "Laksa" }]);
  const partialize = useSuggestionMemoryStore.persist.getOptions().partialize!;
  useUIStore.setState({ allowSearchHistory: false });
  const saved = partialize(useSuggestionMemoryStore.getState()) as { answers: object };
  assert.deepEqual(Object.keys(saved.answers), [POPULAR_SUGGESTIONS_KEY]);
  useUIStore.setState({ allowSearchHistory: true });
  const savedWithHistory = partialize(useSuggestionMemoryStore.getState()) as { answers: object };
  assert.deepEqual(Object.keys(savedWithHistory.answers).sort(), ["", "lak"]);
});
