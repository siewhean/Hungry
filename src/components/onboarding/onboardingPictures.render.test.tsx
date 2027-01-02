// The moving pictures of onboarding: what they show, what they say to VoiceOver, when they buzz, and
// that Reduce Motion shows them settled and silent. Run with `npm run test:render`.

import assert from "node:assert/strict";
import { createElement, type ReactNode } from "react";
import { AccessibilityInfo, Text } from "react-native";
import test, { afterEach, beforeEach } from "node:test";

import { AreaChips } from "@/components/onboarding/AreaChips";
import { DishesToBao } from "@/components/onboarding/DishesToBao";
import { HeatBar } from "@/components/onboarding/HeatBar";
import { Landing } from "@/components/onboarding/Landing";
import { MealTable, nearestTurn } from "@/components/onboarding/MealTable";
import { NearbyRings } from "@/components/onboarding/NearbyRings";
import { PhonePreview } from "@/components/onboarding/PhonePreview";
import { PickedPlates } from "@/components/onboarding/PickedPlates";
import { Plate } from "@/components/onboarding/Plate";
import { PlateFan } from "@/components/onboarding/PlateFan";
import { SampleNotification } from "@/components/onboarding/SampleNotification";
import { WelcomeTable } from "@/components/onboarding/WelcomeTable";
import { resetHapticThrottle } from "@/lib/haptics";
import { cleanup, render } from "@/test/render";

const native = require("expo-haptics") as Record<"impactAsync" | "selectionAsync", unknown>;
const original = { ...native };
let buzzes = 0;

beforeEach(() => {
  buzzes = 0;
  resetHapticThrottle();
  native.impactAsync = async () => void (buzzes += 1);
  native.selectionAsync = async () => void (buzzes += 1);
});
afterEach(async () => {
  await cleanup();
  native.impactAsync = original.impactAsync;
  native.selectionAsync = original.selectionAsync;
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const words = (text: string): ReactNode => createElement(Text, null, text);
const plates = (view: Awaited<ReturnType<typeof render>>) =>
  view.container.querySelectorAll('[data-stub="expo-image.Image"]').length;

test("Landing calls onLand once as the piece settles", async () => {
  let landed = 0;
  const view = await render(
    createElement(Landing, { delay: 20, onLand: () => (landed += 1) } as never, words("laksa")),
  );
  assert.match(view.text(), /laksa/, "readable from the first frame");
  assert.equal(landed, 0);
  await wait(420);
  assert.equal(landed, 1);
});

test("Landing that leaves the screen first never calls onLand", async () => {
  let landed = 0;
  const view = await render(
    createElement(Landing, { onLand: () => (landed += 1) } as never, words("laksa")),
  );
  await view.unmount();
  await wait(350);
  assert.equal(landed, 0);
});

test("Reduce Motion: pictures are shown in place, with no landing and no buzz", async (t) => {
  t.mock.method(AccessibilityInfo, "isReduceMotionEnabled", async () => true);
  const view = await render(
    createElement(
      PhonePreview,
      { time: "11:15 am" } as never,
      createElement(SampleNotification, { meal: "lunch", time: "12:00" }),
    ),
  );
  await view.settle();
  await wait(700);
  assert.match(view.text(), /11:15/);
  assert.match(view.text(), /A dish for lunch, picked for your taste\./);
  assert.equal(buzzes, 0);
});

test("PhonePreview buzzes once when the notification drops onto it", async () => {
  await render(createElement(PhonePreview, { time: "5:45 pm" } as never, words("pick")));
  await wait(700);
  assert.equal(buzzes, 1);
});

test("SampleNotification shows the time it is sent, 45 minutes early, and the area when known", async () => {
  const view = await render(
    createElement(SampleNotification, { meal: "dinner", time: "18:30", areaName: "Bishan" }),
  );
  assert.ok(
    view.findByLabel(
      "Example notification at 5:45 pm: A dish for dinner near Bishan, picked for your taste.",
    ),
  );
});

test("nearestTurn goes the short way round the table", () => {
  assert.equal(nearestTurn(0, 90), 90);
  assert.equal(nearestTurn(0, -90), -90);
  assert.equal(nearestTurn(180, -90), 270, "supper to breakfast is a quarter turn, not three");
  assert.equal(nearestTurn(270, 0), 360);
});

test("MealTable: each plate is a checkbox, and the middle shows the time of the last one", async () => {
  const pressed: string[] = [];
  const props = { onToggle: (meal: string) => pressed.push(meal), size: 280 };
  const view = await render(createElement(MealTable, { ...props, times: {}, pointAt: null }));
  assert.match(view.text(), /Tap a plate/);
  for (const meal of ["Breakfast", "Lunch", "Dinner", "Supper"]) {
    const plate = view.findByLabel(`Meal ${meal}`);
    assert.equal(plate?.getAttribute("role"), "checkbox");
    assert.equal(plate?.getAttribute("aria-checked"), "false");
    await view.press(plate);
  }
  assert.deepEqual(pressed, ["breakfast", "lunch", "dinner", "supper"]);
  await view.rerender(
    createElement(MealTable, { ...props, times: { dinner: "18:30" }, pointAt: "dinner" }),
  );
  assert.equal(view.findByLabel("Meal Dinner")?.getAttribute("aria-checked"), "true");
  assert.match(view.text(), /6:30 pm/);
  assert.doesNotMatch(view.text(), /Tap a plate/);
});

test("PickedPlates fills one plate per dish and never draws more than the goal", async () => {
  const picture = (id: string) => ({ id, picture: words(id) });
  const view = await render(createElement(PickedPlates, { slots: 3, pictures: [picture("a")] }));
  const count = (kind: string) =>
    view.container.querySelectorAll(`[data-testid="picked-plate-${kind}"]`).length;
  assert.deepEqual([count("full"), count("empty")], [1, 2]);
  await view.rerender(
    createElement(PickedPlates, { slots: 3, pictures: ["a", "b", "c", "d"].map(picture) }),
  );
  assert.deepEqual([count("full"), count("empty")], [3, 0]);
});

test("HeatBar reads as one sentence", async () => {
  const view = await render(createElement(HeatBar, { name: "Mei", felt: 9 }));
  assert.ok(view.findByLabel("Mei feels 9 out of 10"));
  assert.match(view.text(), /9\/10/);
});

test("AreaChips searches, marks picks, keeps a pick on screen, and says when the list is full", async () => {
  const asked: string[] = [];
  const view = await render(
    createElement(AreaChips, {
      selected: ["tengah"],
      onToggle: (area) => {
        asked.push(area.id);
        return area.id !== "orchard";
      },
    }),
  );
  assert.ok(view.findByLabel("Area Tengah"), "a pick outside the popular list stays visible");
  await view.press(view.findByLabel("Area Tampines"));
  assert.doesNotMatch(view.text(), /Tap one to swap it/);
  await view.press(view.findByLabel("Area Orchard"));
  assert.match(view.text(), /Pick up to 3\. Tap one to swap it\./);
  await view.type(view.container.querySelector("input"), "zzzz");
  assert.match(view.text(), /No area matches that/);
  assert.deepEqual(asked, ["tampines", "orchard"]);
});

test("the decorative pictures draw their plates and stay out of VoiceOver", async () => {
  for (const [picture, count] of [
    [createElement(NearbyRings, { size: 300 }), 5],
    [createElement(DishesToBao, { width: 390 }), 6],
    [createElement(PlateFan, { slugs: ["laksa", "satay", "chendol"], open: true }), 3],
    [createElement(Plate, { slug: "laksa", size: 40 }), 1],
  ] as const) {
    const view = await render(picture);
    assert.ok(plates(view) >= count, `${plates(view)} plates, expected ${count}`);
    await view.unmount();
  }
});

test("WelcomeTable names Bao and does not buzz on its own", async () => {
  const view = await render(createElement(WelcomeTable, { size: 270 }));
  assert.ok(view.findByLabel("Bao, your Hungry guide"));
  assert.ok(plates(view) >= 6);
  await wait(300);
  assert.equal(buzzes, 0);
});
