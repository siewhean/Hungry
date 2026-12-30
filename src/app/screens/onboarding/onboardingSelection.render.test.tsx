import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { CRAVING_ARCHETYPES } from "@/features/onboarding/cravingArchetypes";
import { clearExperimentOverrides, setExperimentOverride } from "@/lib/experiments/experiments";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useOnboardingDraftStore } from "@/store/useOnboardingDraftStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { OnboardingDishGridScreen } from "./OnboardingDishGridScreen";
import { OnboardingNameScreen } from "./OnboardingNameScreen";
import { OnboardingResultsScreen } from "./OnboardingResultsScreen";
import { OnboardingAreasScreen } from "./OnboardingAreasScreen";
import { OnboardingLoadingScreen } from "./OnboardingLoadingScreen";
import { OnboardingSwipeScreen } from "./OnboardingSwipeScreen";
import { TasteQuizScreen } from "./TasteQuizScreen";
import { clearOnboardingDishPool, loadOnboardingDishPool } from "./tastePicks";

// The render harness normally supplies no Rive file. Observe the same named
// trigger the native view receives, without simulating animation frames.
const rive = require("@rive-app/react-native") as Record<string, unknown>;
const originals = {
  useRiveFile: rive.useRiveFile,
  useViewModelInstance: rive.useViewModelInstance,
  useRiveTrigger: rive.useRiveTrigger,
  RiveView: rive.RiveView,
};
let reactions = 0;
let machine: string | undefined;
beforeEach(async () => {
  clearOnboardingDishPool();
  useOnboardingAnswersStore.getState().reset();
  useOnboardingDraftStore.getState().clearDraft();
  await enterScenario("guest");
  useUIStore.setState({ reducedMotionEnabled: false });
  machine = undefined;
  reactions = 0;
  const instance = {};
  const riveFile = {};
  const trigger = () => {
    reactions += 1;
  };
  Object.assign(rive, {
    useRiveFile: () => ({ riveFile }),
    useViewModelInstance: () => ({ instance }),
    useRiveTrigger: (name: string) => ({ trigger: name === "onTap" ? trigger : () => {} }),
    RiveView: ({ stateMachineName }: { stateMachineName: string }) => {
      machine = stateMachineName;
      return null;
    },
  });
});
afterEach(async () => {
  await cleanup();
  clearExperimentOverrides();
  Object.assign(rive, originals);
  useUIStore.setState({ reducedMotionEnabled: false });
});

test("Bao reacts once to a new taste answer and stays still on a repeated tap", async () => {
  setExperimentOverride("onboarding_quiz_layout_v1", "test");
  const view = await renderScreen(TasteQuizScreen, { name: "TasteQuiz" });
  assert.equal(machine, "BaoChoice");
  assert.equal(reactions, 0);
  await view.press(view.findByTestId("taste-tile-1"));
  assert.equal(reactions, 1);
  await view.press(view.findByTestId("taste-tile-1"));
  assert.equal(reactions, 1);
});

test("Bao reacts to a new heart, never to loading the grid or removing a heart", async () => {
  const first = CRAVING_ARCHETYPES[0];
  assert.ok(first);
  const view = await renderScreen(OnboardingDishGridScreen, { name: "OnboardingDishGrid" });
  await view.settle();
  assert.equal(machine, "BaoChoice");
  assert.equal(reactions, 0);
  await view.press(view.findByLabel(first.name));
  assert.equal(reactions, 1);
  await view.press(view.findByLabel(first.name + ", liked"));
  assert.equal(reactions, 1);
});

test("Bao stays neutral on a pass", async () => {
  const view = await renderScreen(OnboardingSwipeScreen, { name: "OnboardingSwipe" });
  await view.settle();
  assert.equal(machine, "BaoChoice");
  await view.press(view.findByLabel(/^Not for me/));
  assert.equal(useOnboardingAnswersStore.getState().passedDishIds.length, 1);
  assert.equal(reactions, 0);
});

test("a swipe heart records the choice without reacting under Reduce Motion", async () => {
  useUIStore.setState({ reducedMotionEnabled: true });
  const view = await renderScreen(OnboardingSwipeScreen, { name: "OnboardingSwipe" });
  await view.settle();
  await view.press(view.findByLabel(/^Love it/));
  assert.equal(useOnboardingAnswersStore.getState().likedDishIds.length, 1);
  assert.equal(reactions, 0);
  assert.equal(machine, undefined);
});

test("the name step waves and the area step is still", async () => {
  const view = await renderScreen(OnboardingNameScreen, { name: "OnboardingName" });
  assert.equal(machine, "BaoWave");
  await view.unmount();
  machine = undefined;
  await renderScreen(OnboardingAreasScreen, { name: "OnboardingAreas" });
  assert.equal(machine, undefined);
});

test("loading uses the quiet idle machine", async () => {
  await renderScreen(OnboardingLoadingScreen, { name: "OnboardingLoading" });
  assert.equal(machine, "BaoIdle");
});

test("results cheer only when dishes are available", async () => {
  const view = await renderScreen(OnboardingResultsScreen, { name: "OnboardingResults" });
  await view.settle();
  assert.ok(view.findByLabel(/^Save /));
  assert.equal(machine, "BaoCheer");
  await view.unmount();
  machine = undefined;
  for (const dish of await loadOnboardingDishPool())
    useOnboardingAnswersStore.getState().recordSwipe(dish.id, false);
  const empty = await renderScreen(OnboardingResultsScreen, { name: "OnboardingResults" });
  await empty.settle();
  assert.match(empty.text(), /No picks match/);
  assert.equal(machine, undefined);
});
