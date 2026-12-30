// List edit after someone else's change, clearing a description, a deleted list, the shared list
// page (Report, score, price) and the Lists tabs. Run with
// `node scripts/test-render.mjs src/app/screens/portfolio/portfolioFixes.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { PortfolioCollaboratorsScreen } from "@/app/screens/portfolio/PortfolioCollaboratorsScreen";
import { PortfolioDetailScreen } from "@/app/screens/portfolio/PortfolioDetailScreen";
import { PortfolioEditScreen } from "@/app/screens/portfolio/PortfolioEditScreen";
import { PortfolioItemPickerScreen } from "@/app/screens/portfolio/PortfolioItemPickerScreen";
import { PortfolioPublicViewScreen } from "@/app/screens/portfolio/PortfolioPublicViewScreen";
import { PortfolioSearchScreen } from "@/app/screens/portfolio/PortfolioSearchScreen";
import { PortfoliosHomeScreen } from "@/app/screens/portfolio/PortfoliosHomeScreen";
import { PortfolioItemRow } from "@/components/portfolio";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { PortfolioCreateInput } from "@/lib/services/types";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useSessionStore } from "@/store/useSessionStore";
import { cleanup, render, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { Portfolio, PortfolioCollaborator, PublicPortfolio } from "@/types/domain";
import { act, createElement } from "react";

const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

beforeEach(async () => {
  await enterScenario("user");
});
afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
  usePortfolioStore.getState()._reset();
});

const service = () => getHungryService().portfolio;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ownList(overrides: Partial<Portfolio> = {}): Promise<Portfolio> {
  return usePortfolioStore.getState().createPortfolio({
    name: "Supper spots",
    description: "Late food",
    type: "recommendation",
    visibility: "public",
    ...overrides,
  });
}

function openEdit(portfolioId: string) {
  return renderScreen(PortfolioEditScreen as never, {
    name: "PortfolioEdit",
    params: { portfolioId },
  });
}

/** Someone else changes the list on the server after this phone read it. */
async function changeElsewhere(id: string, updates: Partial<PortfolioCreateInput>) {
  // The mock's version is a millisecond clock: make sure this write gets a later one.
  await wait(5);
  await service().updatePortfolio(id, updates);
}

const titleBox = (view: RenderResult) => view.findByLabel("Title") as HTMLInputElement;
const descriptionBox = (view: RenderResult) => view.findByLabel("Description") as HTMLInputElement;
const saveButton = (view: RenderResult) => view.findByLabel("Save changes");

test("a second Save after a conflict never puts back the older visibility", async () => {
  const list = await ownList();
  const view = await openEdit(list.id);
  await view.type(titleBox(view), "My supper spots");
  await changeElsewhere(list.id, { visibility: "private", description: "Changed elsewhere" });

  await view.press(saveButton(view));
  assert.ok(view.findByText("This list changed somewhere else"));
  // Untouched fields now show the newest version; the edited title is kept.
  assert.equal(descriptionBox(view).value, "Changed elsewhere");
  assert.equal(titleBox(view).value, "My supper spots");

  // Save waits for a choice.
  await view.press(saveButton(view));
  let stored = await service().getPortfolio(list.id);
  assert.equal(stored.name, "Supper spots");
  assert.equal(stored.visibility, "private");

  await view.press(view.findByText("Keep my edits"));
  await view.press(saveButton(view));
  stored = await service().getPortfolio(list.id);
  assert.equal(stored.name, "My supper spots");
  assert.equal(stored.visibility, "private", "the list stays private");
  assert.equal(stored.description, "Changed elsewhere");
  assert.ok(view.navigation.calls.some((call) => call.method === "goBack"));
});

test("Use the newest version drops the edits and shows what the other person saved", async () => {
  const list = await ownList();
  const view = await openEdit(list.id);
  await view.type(titleBox(view), "My supper spots");
  await changeElsewhere(list.id, { name: "Team supper" });
  await view.press(saveButton(view));
  await view.press(view.findByText("Use the newest version"));
  assert.equal(titleBox(view).value, "Team supper");
  assert.equal(view.findByText("This list changed somewhere else"), null);
});

test("a newer version loaded while the form opens replaces the saved copy's old values", async () => {
  const list = await ownList();
  await changeElsewhere(list.id, { name: "Team supper", visibility: "private" });
  // The phone still holds the old copy when the form opens.
  const view = await openEdit(list.id);
  assert.equal(titleBox(view).value, "Team supper");
  await view.type(descriptionBox(view), "New words");
  await view.press(saveButton(view));
  const stored = await service().getPortfolio(list.id);
  assert.equal(stored.visibility, "private");
  assert.equal(stored.name, "Team supper");
  assert.equal(stored.description, "New words");
});

test("an emptied description is cleared", async () => {
  const list = await ownList();
  const view = await openEdit(list.id);
  await view.type(descriptionBox(view), "");
  await view.press(saveButton(view));
  assert.ok(!(await service().getPortfolio(list.id)).description);
});

test("a deleted list says so instead of opening the copy saved on this phone", async () => {
  const list = await ownList();
  await service().deletePortfolio(list.id);
  assert.ok(usePortfolioStore.getState().portfolios.some((entry) => entry.id === list.id));
  const params = { portfolioId: list.id };
  const detail = await renderScreen(PortfolioDetailScreen as never, {
    name: "PortfolioDetail",
    params,
  });
  assert.ok(detail.findByText("List not found"));
  assert.equal(detail.findByText("Supper spots"), null);
  await detail.unmount();

  const edit = await openEdit(list.id);
  assert.ok(edit.findByText("List not found"));
});

test("a list that fails to load for another reason keeps showing the saved copy", async () => {
  const list = await ownList();
  stub(service(), "getPortfolio", async () => {
    throw new Error("Network request failed");
  });
  const view = await renderScreen(PortfolioDetailScreen as never, {
    name: "PortfolioDetail",
    params: { portfolioId: list.id },
  });
  assert.ok(view.findByText("Supper spots"));
});

const SHARED: PublicPortfolio = {
  id: "shared-list",
  ownerId: "someone-else",
  name: "Noodle ranking",
  ownerDisplayName: "Mei",
  type: "ranking",
  items: [
    {
      itemType: "dish",
      dishId: "d1",
      name: "Signature Braised Duck Kway Chap With Extra Everything",
      stallName: "Ah Seng",
      price: 0,
      score: 9,
    },
    { itemType: "dish", dishId: "d2", name: "Laksa", stallName: "328", price: 6.5 },
  ],
};

function openShared() {
  stub(service(), "getPublicPortfolio", async () => SHARED);
  return renderScreen(PortfolioPublicViewScreen as never, {
    name: "PortfolioPublicView",
    params: { portfolioId: SHARED.id },
  });
}

test("a shared list can be reported by someone who does not own it", async () => {
  const flags: unknown[][] = [];
  stub(service(), "flagPortfolio", async (...args) => {
    flags.push(args);
  });
  const view = await openShared();
  await view.press(view.findByLabel("Report this list"));
  await view.press(view.findByText("Spam"));
  await view.press(view.findByText("Send report"));
  assert.deepEqual(flags, [[SHARED.id, "spam", undefined]]);
});

test("a guest who reports a shared list signs in first and comes back to it", async () => {
  await enterScenario("guest");
  const view = await openShared();
  await view.press(view.findByLabel("Report this list"));
  assert.deepEqual(view.navigation.calls.at(-1), {
    method: "navigate",
    args: ["AuthStack", { screen: "Login" }],
  });
  assert.deepEqual(useSessionStore.getState().returnRoute, {
    name: "PortfolioPublicView",
    params: { portfolioId: SHARED.id },
  });
});

test("the owner of a shared list is not offered Report", async () => {
  const owner = await ownList();
  stub(service(), "getPublicPortfolio", async () => ({ ...SHARED, ownerId: owner.ownerId }));
  const view = await renderScreen(PortfolioPublicViewScreen as never, {
    name: "PortfolioPublicView",
    params: { portfolioId: SHARED.id },
  });
  assert.ok(view.findByText("Your list"));
  assert.equal(view.findByLabel("Report this list"), null);
});

test("a shared list shows the score in its own text and leaves out an unknown price", async () => {
  const view = await openShared();
  assert.ok(view.findByText("9/10"), "the score is not part of the shortened name");
  assert.ok(view.findByText("Ah Seng"));
  assert.ok(view.findByText("328 · S$6.50"));
  assert.doesNotMatch(view.text(), /S\$0\.00/);
});

test("a list row leaves out an unknown price", async () => {
  const noop = () => undefined;
  const view = await render(
    createElement(PortfolioItemRow, {
      item: {
        id: "i1",
        portfolioId: "p1",
        itemType: "dish",
        dishId: "d1",
        position: 0,
        createdAt: "",
        updatedAt: "",
      },
      label: "Laksa",
      detail: { name: "Laksa", stallName: "328", price: 0 },
      index: 0,
      totalCount: 1,
      canEdit: false,
      onOpen: noop,
      onMoveUp: noop,
      onMoveDown: noop,
      onEdit: noop,
      onDelete: noop,
    } as never),
  );
  assert.ok(view.findByText("Dish · 328"));
});

test("the Lists tabs are as wide as their names and scroll instead of being cut off", async () => {
  const view = await renderScreen(PortfoliosHomeScreen as never, { name: "PortfoliosHome" });
  assert.ok(view.findByText("Shared"));
  const shared = view.findByLabel("Shared with me lists");
  assert.ok(shared, "screen readers still hear the full name");
  // Equal quarters of the row ("flex: 1") are what cut "Following" off on a small phone.
  assert.notEqual(window.getComputedStyle(shared).flexGrow, "1");
  const row = shared.closest("[role='tablist']")?.parentElement?.parentElement;
  assert.ok(row);
  assert.equal(window.getComputedStyle(row).overflowX, "auto");
});

// ─── Adding, searching and loading lists when the connection drops ───────────────────────────

test("a dish that could not be added says so inside the sheet, and can be tried again", async () => {
  const list = await ownList();
  const view = await renderScreen(PortfolioItemPickerScreen as never, {
    name: "PortfolioItemPicker",
    params: { portfolioId: list.id, mode: "dish" },
  });
  await wait(300);
  await view.settle();
  const { addPortfolioItem } = service();
  let fail = true;
  stub(service(), "addPortfolioItem", async (...args) => {
    if (fail) throw new Error("Network request failed");
    return addPortfolioItem.apply(service(), args);
  });
  await view.press(view.findByLabel(/^Add .* to list$/));
  await view.press(view.findByText("Add to list"));
  assert.ok(view.findByText("Network request failed"));
  assert.equal(view.navigation.calls.length, 0, "the sheet stays open");

  fail = false;
  await view.press(view.findByText("Add to list"));
  assert.equal(view.findByText("Network request failed"), null);
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});

test("a failed dish search in the picker has Retry", async () => {
  const list = await ownList();
  const { discovery } = getHungryService();
  const original = discovery.searchDishes;
  let fail = true;
  stub(discovery, "searchDishes", (async (...args: Parameters<typeof original>) => {
    if (fail) throw new Error("offline");
    return original.apply(discovery, args);
  }) as typeof original);
  const view = await renderScreen(PortfolioItemPickerScreen as never, {
    name: "PortfolioItemPicker",
    params: { portfolioId: list.id, mode: "dish" },
  });
  await view.type(view.findByLabel("Search"), "laksa");
  await wait(300);
  await view.settle();
  assert.ok(view.findByText("Couldn't search right now"));
  fail = false;
  await view.press(view.findByText("Retry"));
  await wait(300);
  await view.settle();
  assert.equal(view.findByText("Couldn't search right now"), null);
  assert.ok(view.findByLabel(/^Add .*laksa.* to list$/i));
});

test("changing an item's score that fails to save says so inside the sheet", async () => {
  const list = await ownList();
  await usePortfolioStore
    .getState()
    .addItem({ portfolioId: list.id, itemType: "dish", dishId: "dish-laksa", score: 7 });
  const view = await renderScreen(PortfolioDetailScreen as never, {
    name: "PortfolioDetail",
    params: { portfolioId: list.id },
  });
  await view.press(view.findByLabel(/^Edit /));
  stub(service(), "updatePortfolioItem", async () => {
    throw new Error("Network request failed");
  });
  await view.type(view.findByLabel("Score"), "9");
  await view.press(view.findByText("Save"));
  assert.ok(view.findByText("Network request failed"));
});

test("an older list search that answers late never replaces the newer one", async () => {
  const answers = new Map<string, { resolve: (rows: Portfolio[]) => void; reject: () => void }>();
  stub(
    service(),
    "searchPortfolios",
    (query: string) =>
      new Promise<Portfolio[]>((resolve, reject) => {
        answers.set(query, { resolve, reject: () => reject(new Error("offline")) });
      }),
  );
  const row = (name: string) =>
    ({ id: name, name, type: "ranking", visibility: "public" }) as unknown as Portfolio;
  const view = await renderScreen(PortfolioSearchScreen as never, { name: "PortfolioSearch" });
  assert.doesNotMatch(view.text(), /by title, notes, or type/);
  const submit = async (query: string) => {
    const input = view.findByLabel("Search") as HTMLInputElement;
    await view.type(input, query);
    input.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    await view.settle();
  };
  await submit("rice");
  await submit("noodles");
  await submit("soup");
  assert.deepEqual([...answers.keys()], ["rice", "noodles", "soup"]);

  answers.get("soup")!.resolve([row("Best soup")]);
  await view.settle();
  answers.get("rice")!.resolve([row("Best rice")]);
  answers.get("noodles")!.reject();
  await view.settle();
  assert.ok(view.findByText("Best soup"));
  assert.equal(view.findByText("Best rice"), null);
  assert.equal(view.findByText("Couldn't search lists"), null);
});

test("a lists tab that fails late does not show its error on the tab you moved to", async () => {
  const original = usePortfolioStore.getState().loadPortfolioScope;
  restores.push(() => usePortfolioStore.setState({ loadPortfolioScope: original }));
  const fails: Record<string, () => void> = {};
  usePortfolioStore.setState({
    loadPortfolioScope: (scope) =>
      new Promise<void>((_, reject) => {
        fails[scope] = () => reject(new Error("offline"));
      }),
  });
  const view = await renderScreen(PortfoliosHomeScreen as never, { name: "PortfoliosHome" });
  await view.press(view.findByLabel("Shared with me lists"));
  fails.mine();
  await view.settle();
  assert.equal(view.findByText("Couldn't load lists"), null, "Shared is still loading");
  fails.shared();
  await view.settle();
  assert.ok(view.findByText("Couldn't load lists"));
});

function openCollaborators(portfolioId: string) {
  return renderScreen(PortfolioCollaboratorsScreen as never, {
    name: "PortfolioCollaborators",
    params: { portfolioId },
  });
}

test("everyone you follow can be added to a list, past the first 500", async () => {
  const list = await ownList();
  const people = Array.from({ length: 501 }, (_, index) => ({
    userId: `person-${index}`,
    displayName: index === 500 ? "Wei Jie Last" : `Friend ${index}`,
  }));
  stub(service(), "getPortfolioCollaborators", async () => []);
  stub(getHungryService().social, "listFollowing", async (_id, page) =>
    people.slice(page?.offset ?? 0, (page?.offset ?? 0) + (page?.limit ?? 100)),
  );
  const view = await openCollaborators(list.id);
  await view.type(
    document.body.querySelector("input[placeholder='Search people you follow']") as never,
    "wei jie",
  );
  assert.ok(view.findByText("Wei Jie Last"));
});

test("a changed role and a new collaborator show even when the list can't be read again", async () => {
  const list = await ownList();
  let offline = false;
  stub(service(), "getPortfolioCollaborators", async () => {
    if (offline) throw new Error("offline");
    return [
      {
        id: "c1",
        portfolioId: list.id,
        userId: "friend-1",
        role: "viewer",
        createdAt: "2026-10-01T00:00:00Z",
        displayName: "Mei Ling",
      } as PortfolioCollaborator,
    ];
  });
  stub(service(), "updatePortfolioCollaboratorRole", async () => undefined);
  stub(service(), "addPortfolioCollaborator", async () => undefined);
  stub(getHungryService().social, "listFollowing", async () => [
    { userId: "friend-2", displayName: "Arjun" },
  ]);
  const view = await openCollaborators(list.id);
  offline = true;
  const rows = () =>
    (usePortfolioStore.getState().collaborators[list.id] ?? []).map((row) => [
      row.displayName,
      row.role,
    ]);
  await view.press(view.findByText("Make editor"));
  assert.ok(view.findByText("Make viewer"), "the row says what the server holds");
  assert.deepEqual(rows(), [["Mei Ling", "editor"]]);
  await view.press(view.findByLabel("Add Arjun as viewer"));
  assert.ok(view.findByText("Added"));
  assert.deepEqual(rows(), [
    ["Mei Ling", "editor"],
    ["Arjun", "viewer"],
  ]);
});

test("removing a collaborator says a public list can still be seen", async () => {
  const list = await ownList();
  stub(service(), "getPortfolioCollaborators", async () => [
    {
      id: "c1",
      portfolioId: list.id,
      userId: "friend-1",
      role: "viewer",
      createdAt: "2026-10-01T00:00:00Z",
      displayName: "Mei Ling",
    } as PortfolioCollaborator,
  ]);
  const view = await openCollaborators(list.id);
  await view.press(document.body.querySelector("[aria-label^='Remove ']") as HTMLElement);
  assert.match(view.text(), /If this list is public, they can still see it/);
});

test("a link to another list never leaves the last list on screen", async () => {
  stub(service(), "getPublicPortfolio", async (id) => {
    if (id === SHARED.id) return SHARED;
    throw new Error("offline");
  });
  const open = (portfolioId: string) =>
    createElement(PortfolioPublicViewScreen as never, {
      navigation: { setParams() {}, navigate() {}, goBack() {} },
      route: { key: "list", name: "PortfolioPublicView", params: { portfolioId } },
    });
  const view = await render(open(SHARED.id));
  await view.settle();
  assert.ok(view.findByText("Noodle ranking"));
  await view.rerender(open("another-list"));
  await view.settle();
  assert.ok(!view.findByText("Noodle ranking"));
  assert.ok(view.findByText("Couldn't load this list"));
  assert.ok(view.findByText("Retry"));
});

test("saving a shared list before its status is read still shows it as saved", async () => {
  let answer: (following: boolean) => void = () => undefined;
  stub(
    service(),
    "isFollowingPortfolio",
    () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      }),
  );
  stub(service(), "followPortfolio", async () => undefined);
  const view = await openShared();
  await view.press(view.findByText("Save this list"));
  assert.equal(usePortfolioStore.getState().follows[SHARED.id], true);
  await act(async () => answer(false));
  await view.settle();
  assert.equal(usePortfolioStore.getState().follows[SHARED.id], true);
  assert.ok(!view.findByText("Save this list"));
});
