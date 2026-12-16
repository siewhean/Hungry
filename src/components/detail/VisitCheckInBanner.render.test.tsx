// VisitCheckInBanner: the "Did you try it?" card a few hours after Directions.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { VisitCheckInBanner } from "@/components/detail/VisitCheckInBanner";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { VISIT_CHECKIN_MIN_MS, useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import { cleanup, render } from "@/test/render";

const originalSetDishTried = useProfileStore.getState().setDishTried;

afterEach(async () => {
  await cleanup();
  useProfileStore.setState({ setDishTried: originalSetDishTried });
  useVisitCheckInStore.getState().reset();
  useUIStore.setState({ toast: null });
});

function pendVisit() {
  useVisitCheckInStore.getState().recordDirectionsTap(
    {
      dishId: "dish-1",
      venueId: "venue-1",
      dishName: "Laksa",
      venueName: "Sungei Road",
      tags: [],
    },
    Date.now() - VISIT_CHECKIN_MIN_MS - 60_000,
  );
}

test("a failed 'Yes' says so, keeps the card up and lets the diner try again", async () => {
  pendVisit();
  useProfileStore.setState({
    setDishTried: async () => {
      throw new Error("offline");
    },
  });
  const original = console.error;
  console.error = () => undefined;
  try {
    const view = await render(createElement(VisitCheckInBanner));
    await view.press(view.findByTestId("visit-checkin-confirm"));
    await view.settle();
    assert.match(useUIStore.getState().toast?.message ?? "", /Couldn't mark it as tried/);
    assert.ok(useVisitCheckInStore.getState().pendingVisit, "the check-in is still pending");
    assert.ok(view.findByTestId("visit-checkin-banner"));
  } finally {
    console.error = original;
  }
});

test("a good 'Yes' marks the dish tried and closes the card", async () => {
  pendVisit();
  const tried: string[] = [];
  useProfileStore.setState({
    setDishTried: async (dishId: string) => {
      tried.push(dishId);
      return true;
    },
  });
  const view = await render(createElement(VisitCheckInBanner));
  await view.press(view.findByTestId("visit-checkin-confirm"));
  await view.settle();
  assert.deepEqual(tried, ["dish-1"]);
  assert.equal(useVisitCheckInStore.getState().pendingVisit, null);
  assert.match(useUIStore.getState().toast?.message ?? "", /Marked Laksa as tried/);
});
