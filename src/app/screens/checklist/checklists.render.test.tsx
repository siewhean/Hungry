// Checklist pages: loading, failed and empty are told apart, and typing is never thrown away.
// Run with `node scripts/test-render.mjs <this file>`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { ChecklistDetailScreen } from "@/app/screens/checklist/ChecklistDetailScreen";
import { ChecklistItemPickerScreen } from "@/app/screens/checklist/ChecklistItemPickerScreen";
import { ChecklistsHomeScreen } from "@/app/screens/checklist/ChecklistsHomeScreen";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useChecklistStore } from "@/store/useChecklistStore";
import { useReadCacheStore } from "@/store/useReadCacheStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { Checklist, ChecklistItem } from "@/types/domain";

const LIST: Checklist = {
  id: "list-1",
  userId: "user",
  name: "Weekend",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  itemCount: 1,
};
const item = (id: string, over: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id,
  checklistId: LIST.id,
  itemType: "custom",
  customText: `Item ${id}`,
  position: 0,
  updatedAt: "2026-12-01T00:00:00.000Z",
  createdAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}
const offline = async () => {
  throw new Error("offline");
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}
const store = () => useChecklistStore.getState();
const lists = () => getHungryService().checklist;

beforeEach(async () => {
  await enterScenario("user");
  store()._reset();
  useReadCacheStore.setState(useReadCacheStore.getInitialState());
  stub(lists(), "getChecklists", async () => [LIST]);
  stub(lists(), "getChecklistItems", async () => []);
});
afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
});

const openList = () =>
  renderScreen(ChecklistDetailScreen as never, {
    name: "ChecklistDetail",
    params: { checklistId: LIST.id },
  });

test("a failed items read says so with Retry, not 'Nothing here yet'", async () => {
  stub(lists(), "getChecklistItems", offline);
  const view = await openList();
  assert.match(view.text(), /Couldn't load the items/);
  assert.doesNotMatch(view.text(), /Nothing here yet/);
  lists().getChecklistItems = async () => [item("a")];
  await view.press(view.findByLabel("Retry"));
  assert.match(view.text(), /Item a/);
  assert.doesNotMatch(view.text(), /Couldn't load the items/);
});

test("items still loading say so; only a finished empty read says 'Nothing here yet'", async () => {
  const read = deferred<ChecklistItem[]>();
  stub(lists(), "getChecklistItems", () => read.promise);
  const view = await openList();
  assert.match(view.text(), /Loading items/);
  assert.doesNotMatch(view.text(), /Nothing here yet/);
  await act(async () => read.resolve([]));
  await view.settle();
  assert.match(view.text(), /Nothing here yet/);
});

test("a failed checklist read is not 'Checklist not found'; a finished one without it is", async () => {
  stub(lists(), "getChecklists", offline);
  const view = await openList();
  assert.match(view.text(), /Couldn't load this checklist/);
  assert.doesNotMatch(view.text(), /Checklist not found/);
  lists().getChecklists = async () => [];
  await view.press(view.findByLabel("Retry"));
  assert.match(view.text(), /Checklist not found/);
});

test("a failed name lookup never calls a dish deleted, and Retry finds its name", async () => {
  stub(lists(), "getChecklistItems", async () => [
    item("a", { itemType: "dish", customText: undefined, dishId: "dish-x" }),
  ]);
  stub(getHungryService().discovery, "getItemDetails", offline);
  const view = await openList();
  assert.match(view.text(), /Couldn't load name/);
  assert.doesNotMatch(view.text(), /Deleted dish/);
  getHungryService().discovery.getItemDetails = async () =>
    [{ dishId: "dish-x", name: "Laksa" }] as never;
  await view.press(view.findByLabel("Retry loading names"));
  assert.match(view.text(), /Laksa/);
});

for (const outcome of ["saves", "fails"] as const) {
  test(`a name typed while an earlier rename ${outcome} is kept`, async () => {
    const save = deferred<void>();
    stub(lists(), "updateChecklist", (() => save.promise) as never);
    const view = await openList();
    const input = view.findByLabel("Checklist name") as HTMLInputElement;
    await view.type(input, "Lunch");
    await act(async () => {
      input.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
    });
    await view.type(input, "Lunch spots");
    await act(async () => {
      if (outcome === "saves") save.resolve();
      else save.reject(new Error("offline"));
    });
    await view.settle();
    assert.equal(input.value, "Lunch spots");
  });
}

test("a failed rename puts the old name back when nothing newer was typed", async () => {
  stub(lists(), "updateChecklist", offline);
  const view = await openList();
  const input = view.findByLabel("Checklist name") as HTMLInputElement;
  await view.type(input, "Lunch");
  await act(async () => {
    input.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  });
  await view.settle();
  assert.equal(input.value, "Weekend");
});

test("an items read that started before an add does not drop the new item", async () => {
  const old = deferred<ChecklistItem[]>();
  let reads = 0;
  stub(lists(), "getChecklistItems", () => {
    reads += 1;
    return reads === 1 ? old.promise : Promise.resolve([item("a"), item("b")]);
  });
  stub(lists(), "addChecklistItem", async () => item("b"));
  const loading = store().loadChecklistItems(LIST.id);
  await store().addItem({ checklistId: LIST.id, itemType: "custom", customText: "Item b" });
  old.resolve([item("a")]);
  await loading;
  assert.deepEqual(
    store().items[LIST.id].map((entry) => entry.id),
    ["a", "b"],
  );
});

test("the card count follows an add and a removal", async () => {
  await store().loadChecklists();
  stub(lists(), "addChecklistItem", async () => item("b"));
  stub(lists(), "deleteChecklistItem", async () => undefined);
  const view = await renderScreen(ChecklistsHomeScreen as never);
  assert.match(view.text(), /1 item(?!s)/);
  await act(async () => {
    await store().addItem({ checklistId: LIST.id, itemType: "custom", customText: "Item b" });
  });
  assert.match(view.text(), /2 items/);
  await act(async () => {
    await store().deleteItem("b", LIST.id);
  });
  assert.match(view.text(), /1 item(?!s)/);
});

test("My checklists keeps Back while loading and after a failed load", async () => {
  const read = deferred<Checklist[]>();
  stub(lists(), "getChecklists", () => read.promise);
  const view = await renderScreen(ChecklistsHomeScreen as never);
  assert.match(view.text(), /Loading/);
  assert.ok(view.findByLabel("Go back"), "Back while loading");
  await act(async () => read.reject(new Error("offline")));
  await view.settle();
  assert.match(view.text(), /Couldn't load your checklists/);
  await view.press(view.findByLabel("Go back"));
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});

test("a refresh that fails with saved lists reports it, so the page can say so", async () => {
  assert.equal(await store().loadChecklists(), true);
  lists().getChecklists = offline;
  assert.equal(await store().loadChecklists(), false);
  assert.equal(store().checklists.length, 1, "the saved lists stay");
});

test("pull to refresh that fails keeps the cards and shows a message", async () => {
  const view = await renderScreen(ChecklistsHomeScreen as never);
  lists().getChecklists = offline;
  useUIStore.setState({ toast: null });
  await act(async () => pullToRefresh(view.container));
  await view.settle();
  assert.match(view.text(), /Weekend/);
  assert.equal(
    useUIStore.getState().toast?.message,
    "Couldn't refresh your checklists. Try again.",
  );
});

/** jsdom has no pull gesture: calls the list's onRefresh through React's own props. */
function pullToRefresh(container: HTMLElement) {
  for (const element of container.querySelectorAll("*")) {
    const key = Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
    let fiber = key ? (element as never as Record<string, Fiber>)[key] : null;
    while (fiber) {
      const onRefresh = fiber.memoizedProps?.onRefresh;
      if (typeof onRefresh === "function") return onRefresh();
      fiber = fiber.return;
    }
  }
  throw new Error("No list with pull to refresh is on screen.");
}
type Fiber = { memoizedProps?: { onRefresh?: () => void }; return: Fiber | null };

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

test("the item picker tells searching, failed and no results apart", async () => {
  stub(getHungryService().discovery, "searchVenuesByLocation", offline);
  const view = await renderScreen(ChecklistItemPickerScreen as never, {
    name: "ChecklistItemPicker",
    params: { checklistId: LIST.id, mode: "stall" },
  });
  assert.match(view.text(), /Searching/);
  assert.doesNotMatch(view.text(), /No results yet/);
  await wait(300);
  assert.match(view.text(), /Couldn't search/);
  assert.doesNotMatch(view.text(), /No results yet/);

  getHungryService().discovery.searchVenuesByLocation = async () =>
    [{ id: "v1", name: "Laksa House", floor: "L1", unitNumber: "01-01" }] as never;
  await view.press(view.findByLabel("Try again"));
  await wait(300);
  assert.match(view.text(), /Laksa House/);

  getHungryService().discovery.searchVenuesByLocation = offline;
  await view.type(view.findByLabel("Search"), "satay");
  await wait(300);
  assert.match(view.text(), /Couldn't search/);
  assert.doesNotMatch(view.text(), /Laksa House/, "the last search's stall is gone");

  getHungryService().discovery.searchVenuesByLocation = async () => [];
  await view.press(view.findByLabel("Try again"));
  await wait(300);
  assert.match(view.text(), /No results yet/);
});
