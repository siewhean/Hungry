// The adaptive taste quiz only says it is done once the account has the new palate.
// Run with `node scripts/test-render.mjs src/app/screens/discover/AdaptiveTasteQuizScreen.render.test.tsx`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { AdaptiveTasteQuizScreen } from "@/app/screens/discover/AdaptiveTasteQuizScreen";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import type { TasteVector } from "@/types/domain";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

const originalSetTasteVector = useProfileStore.getState().setTasteVector;

beforeEach(async () => {
  await enterScenario("user");
  useSessionStore.getState().setSkippedTasteQuiz(true);
});
afterEach(async () => {
  await cleanup();
  useProfileStore.setState({ setTasteVector: originalSetTasteVector });
});

test("a failed save keeps the finished quiz for Try again, with no success message", async () => {
  const saved: TasteVector[] = [];
  let isOnline = false;
  useProfileStore.setState({
    setTasteVector: async (vector) => {
      saved.push(vector);
      return isOnline;
    },
  });
  const view = await renderScreen(AdaptiveTasteQuizScreen as never, { name: "AdaptiveTasteQuiz" });
  for (let i = 0; i < 10 && view.findByLabel("I'd eat this"); i += 1) {
    await view.press(view.findByLabel("I'd eat this"));
  }
  await view.settle();

  assert.equal(saved.length, 1);
  assert.match(view.text(), /Couldn't save your answers/);
  assert.equal(useUIStore.getState().toast, null);
  assert.equal(useSessionStore.getState().hasSkippedTasteQuiz, true, "Discover still offers it");
  assert.equal(view.navigation.calls.length, 0, "the quiz stays open");

  isOnline = true;
  await view.press(view.findByLabel("Try again"));
  await view.settle();
  assert.deepEqual(saved[1], saved[0], "the same answers are saved");
  assert.equal(useUIStore.getState().toast?.message, "Taste profile updated.");
  assert.equal(useSessionStore.getState().hasSkippedTasteQuiz, false);
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});
