// The guest area page, the shared first-run header and the account recap.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { createElement } from "react";

import { GuestAreaChoice } from "@/app/screens/onboarding/GuestAreaChoice";
import { OnboardingAuthScreen } from "@/app/screens/onboarding/OnboardingAuthScreen";
import { OnboardingTopBar } from "@/components/onboarding/OnboardingTopBar";
import { AppText } from "@/components/ui";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { cleanup, render, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(() => enterScenario("guest"));
afterEach(async () => {
  await cleanup();
  useOnboardingAnswersStore.setState({ usualAreaIds: [], likedDishIds: [], mealTimes: {} });
});

const searchField = (view: RenderResult) =>
  view.container.ownerDocument.querySelector("input") as HTMLInputElement;

async function renderGuest() {
  const chosen: unknown[] = [];
  const view = await render(
    createElement(GuestAreaChoice, {
      onBack: () => chosen.push("back"),
      onChoose: (area, budget) => chosen.push([area.name, budget]),
    }),
  );
  return { chosen, view };
}

test("a guest who changes nothing starts in the first area at any price", async () => {
  const { chosen, view } = await renderGuest();
  await view.press(view.findByText("Continue"));
  assert.deepEqual(chosen, [["Jurong West", undefined]]);
});

test("a guest can search any area, set a price and keep the pick in sight", async () => {
  const { chosen, view } = await renderGuest();
  await view.type(searchField(view), "sengkang");
  await view.press(view.findByLabel("Sengkang"));
  assert.equal(view.findByLabel("Sengkang")?.getAttribute("aria-checked"), "true");
  await view.type(searchField(view), "");
  assert.ok(
    view.findByLabel("Sengkang"),
    "the picked area stays listed after the search is cleared",
  );
  await view.press(view.findByLabel("Up to S$5"));
  await view.press(view.findByText("Continue"));
  assert.deepEqual(chosen, [["Sengkang", 5]]);
});

test("a search with no match says so and keeps the picked area", async () => {
  const { view } = await renderGuest();
  await view.type(searchField(view), "zzzz");
  assert.match(view.text(), /No area matches that/);
  assert.equal(view.findByLabel("Jurong West")?.getAttribute("aria-checked"), "true");
});

test("OnboardingTopBar has a back button only when there is somewhere to go", async () => {
  let backs = 0;
  const bar = (onBack?: () => void) =>
    createElement(OnboardingTopBar, { onBack }, createElement(AppText, null, "progress"));
  const view = await render(bar(() => (backs += 1)));
  await view.press(view.findByLabel("Back"));
  assert.equal(backs, 1);
  await view.rerender(bar());
  assert.equal(view.findByLabel("Back"), null);
  assert.match(view.text(), /progress/);
});

test("the account step shows the answers it will keep, and nothing when all were skipped", async () => {
  const skipped = await renderScreen(OnboardingAuthScreen as never, { name: "OnboardingAuth" });
  assert.equal(skipped.findByLabel(/^Your answers so far/), null);
  await skipped.unmount();

  useOnboardingAnswersStore.setState({ likedDishIds: ["a", "b"] });
  const view = await renderScreen(OnboardingAuthScreen as never, { name: "OnboardingAuth" });
  assert.ok(view.findByLabel("Your answers so far: 2 dishes you like"));
});
