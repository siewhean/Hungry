import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import { act, createElement } from "react";

import { cleanup, render } from "@/test/render";
import { AppText } from "@/components/ui";
import { SpinSavedPill } from "@/components/saved/SpinSavedPill";
import { useCreateChecklist } from "@/features/checklistPortfolio/useCreateChecklist";
import { useDishStalls } from "@/features/saved/useDishStalls";
import { medalsByDish, mergeOwnRatings } from "@/features/saved/useMyDishMarks";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { SavedDishCard } from "@/lib/services/types";
import { useChecklistStore } from "@/store/useChecklistStore";
import type { VenueSummary } from "@/types/domain";

const discovery = getHungryService().discovery;
const original = { ...discovery };
afterEach(async () => {
  Object.assign(discovery, original);
  await cleanup();
});

/** reportError logs to the console in development; this collects the contexts. */
function captureReports(t: { after: (fn: () => void) => void }) {
  const reported: { action?: string }[] = [];
  const { error } = console;
  const globals = globalThis as { __DEV__?: boolean };
  const previousDev = globals.__DEV__;
  globals.__DEV__ = true;
  console.error = (...args: unknown[]) => {
    if (args[0] === "[reportError]") reported.push(args[2] as { action?: string });
  };
  t.after(() => {
    console.error = error;
    globals.__DEV__ = previousDev;
  });
  return reported;
}

const card = (id: string, venueId: string) => ({ id, name: id, venueId }) as SavedDishCard;

test("your stars: the server's answer counts, then a review posted here after it was asked", () => {
  const entry = (rating: number, createdAt: string) => ({ rating, createdAt });
  const asked = Date.parse("2026-12-28T10:00:00Z");
  const entries = {
    old: entry(2, "2026-12-01T00:00:00Z"),
    deletedElsewhere: entry(5, "2026-12-01T00:00:00Z"),
    fresh: entry(4, "2026-12-28T10:00:05Z"),
  };
  assert.deepEqual(mergeOwnRatings(undefined, entries), { old: 2, deletedElsewhere: 5, fresh: 4 });
  assert.deepEqual(
    mergeOwnRatings({ ratings: { old: 3, fresh: 1 }, readStartedAt: asked }, entries),
    { old: 3, fresh: 4 },
    "a review deleted on another phone shows no stars",
  );
});

test("a dish ranked for two foods wears its better medal, and fourth place wears none", () => {
  const top = (place: number, dishId?: string) => ({ place, post: { dishId } as never });
  const food = (foodType: string, places: ReturnType<typeof top>[]) =>
    ({ foodType, top: places }) as never;
  assert.deepEqual(
    medalsByDish({
      foods: [
        food("Laksa", [top(2, "a"), top(3, "b"), top(1)]),
        food("Noodles", [top(1, "a"), top(4, "c")]),
      ],
    }),
    { a: 1, b: 3 },
  );
  assert.deepEqual(medalsByDish(undefined), {});
});

test("the hours of saved dishes are one read, and one more dish reads only its stall", async () => {
  const reads: string[][] = [];
  discovery.getVenuesByIds = async (ids) => {
    reads.push(ids);
    return ids.map((id) => ({ id, name: id }) as VenueSummary);
  };
  const Probe = ({ dishes }: { dishes: SavedDishCard[] }) =>
    createElement(AppText, null, [...useDishStalls(dishes).keys()].sort().join(","));
  const first = [card("d1", "v1"), card("d2", "v2"), card("d3", "v1")];
  const view = await render(createElement(Probe, { dishes: first }));
  await view.settle();
  await view.rerender(createElement(Probe, { dishes: [...first, card("d4", "v3")] }));
  await view.settle();
  assert.deepEqual(reads, [["v1", "v2"], ["v3"]]);
  assert.equal(view.text(), "v1,v2,v3");
});

test("a failed hours read is reported and tried again with the next change", async (t) => {
  const reports = captureReports(t);
  let fail = true;
  discovery.getVenuesByIds = async (ids) => {
    if (fail) throw new Error("offline");
    return ids.map((id) => ({ id, name: id }) as VenueSummary);
  };
  const Probe = ({ dishes }: { dishes: SavedDishCard[] }) =>
    createElement(AppText, null, [...useDishStalls(dishes).keys()].sort().join(","));
  const view = await render(createElement(Probe, { dishes: [card("d1", "v1")] }));
  await view.settle();
  assert.equal(reports[0]?.action, "load_saved_dish_hours");
  fail = false;
  await view.rerender(createElement(Probe, { dishes: [card("d1", "v1"), card("d2", "v2")] }));
  await view.settle();
  assert.equal(view.text(), "v1,v2");
});

test("Can't decide? Spin is one labelled button", async () => {
  let pressed = 0;
  const view = await render(createElement(SpinSavedPill, { onPress: () => (pressed += 1) }));
  await view.press(view.findByLabel("Can't decide? Spin"));
  assert.equal(pressed, 1);
});

test("a new list with progress opens once made, and a failed one opens nothing", async () => {
  const opened: string[] = [];
  const store = useChecklistStore.getState();
  const Probe = () => {
    const { create } = useCreateChecklist((id) => opened.push(id));
    return createElement(SpinSavedPill, { onPress: () => void create() });
  };
  useChecklistStore.setState({ createChecklist: async () => ({ id: "c1" }) as never });
  const view = await render(createElement(Probe));
  await view.press(view.findByLabel("Can't decide? Spin"));
  assert.deepEqual(opened, ["c1"]);
  await act(async () => {
    useChecklistStore.setState({
      createChecklist: async () => {
        throw new Error("offline");
      },
    });
  });
  await view.press(view.findByLabel("Can't decide? Spin"));
  assert.deepEqual(opened, ["c1"]);
  useChecklistStore.setState({ createChecklist: store.createChecklist });
});
