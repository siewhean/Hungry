// Saved page, round three: is the stall open, your own stars and medal on Tried, "Can't decide?
// Spin", sorting stalls, and lists of every kind as one grid of photo tiles (SavedListsSection).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { FavouritesScreen, SavedTabScreen } from "@/app/screens/profile/FavouritesScreen";
import { SavedDishRow } from "@/components/saved";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { SavedDishCard } from "@/lib/services/types";
import { useChecklistStore } from "@/store/useChecklistStore";
import { useLocationStore } from "@/store/useLocationStore";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSavedViewStore } from "@/store/useSavedViewStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { cleanup, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { Portfolio, VenueSummary } from "@/types/domain";

const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]) {
  const original = target[key];
  target[key] = value;
  restores.push(() => {
    target[key] = original;
  });
}

const dish = (id: string, extra: Partial<SavedDishCard> = {}): SavedDishCard => ({
  id,
  name: `Dish ${id}`,
  venueId: `v-${id}`,
  venueName: `Stall ${id}`,
  ...extra,
});
const venue = (id: string, extra: Partial<VenueSummary> = {}) =>
  ({
    id,
    name: `Stall ${id}`,
    buildingId: "b",
    buildingName: "Maxwell",
    isOpen: true,
    operatingHours: "Open 24 hours",
    ...extra,
  }) as VenueSummary;
const SHUT = { closedUntil: "2099-01-01T00:00:00Z" };

const rowProps = {
  tried: false,
  canRemove: true,
  onOpen: () => undefined,
  onRemove: () => undefined,
  onToggleTried: () => undefined,
  onReview: () => undefined,
};

beforeEach(async () => {
  await enterScenario("user");
  useSavedViewStore.getState().reset();
  useLocationStore.setState({ permission: "denied", manualCoordinate: undefined });
  useStallInteractionStore.setState({ interactions: {}, isLoaded: true });
  const { discovery } = getHungryService();
  stub(discovery, "getSavedDishCards", async (ids) => ids.map((id) => dish(id)));
  stub(discovery, "getVenuesByIds", async (ids) =>
    ids.map((id) => venue(id, id === "v-shut" || id === "s-shut" ? SHUT : {})),
  );
  stub(discovery, "getItemDetails", async () => []);
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, favouriteDishIds: ["open", "shut"], reviewedDishIds: [] },
    reviewEntries: {},
  }));
});
afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
});

const openTab = async () => {
  const view = await renderScreen(SavedTabScreen as never, { name: "Saved" });
  await view.settle();
  return view;
};

test("a saved dish says if its stall is open, and Open now hides the closed ones", async () => {
  const view = await openTab();
  assert.ok(view.findByLabel("Open Dish open at Stall open, Open now"));
  assert.ok(view.findByLabel("Open Dish shut at Stall shut, Closed"));
  await view.press(view.findByText("Open now"));
  assert.ok(view.text().includes("Dish open"));
  assert.ok(!view.text().includes("Dish shut"));

  await view.press(view.findByText("Stalls"));
  assert.ok(view.findByText("Open now"), "the choice stays on Stalls");
  await view.press(view.findByText("Tried"));
  assert.equal(view.findByText("Open now"), null, "Tried is a diary: closed stalls stay in it");
});

test("Open now with nothing open says so and offers everything again", async () => {
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, favouriteDishIds: ["shut"] },
  }));
  const view = await openTab();
  await view.press(view.findByText("Open now"));
  assert.match(view.text(), /Nothing open right now/);
  await view.press(view.findByText("Show all"));
  assert.ok(view.text().includes("Dish shut"));
});

test("a saved dish you have tried wears a badge on its photo, and words without one", async () => {
  for (const imageUrl of ["https://img/x.jpg", undefined]) {
    const view = await render(
      createElement(SavedDishRow, { ...rowProps, dish: dish("a", { imageUrl }), tried: true }),
    );
    assert.ok(view.findByText("Tried"));
    assert.ok(view.findByLabel("Open Dish a at Stall a, tried"));
    await cleanup();
  }
});

test("Tried shows your stars and medal, or one tap to rate", async () => {
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, favouriteDishIds: [], reviewedDishIds: ["rated", "unrated"] },
    reviewEntries: { rated: { rating: 4, text: "", tags: [], createdAt: "2026-12-01" } },
  }));
  stub(getHungryService().foodRanking, "listFoods", async () => ({
    foods: [
      {
        foodType: "Laksa",
        top: [{ place: 1, post: { dishId: "rated" } as never }],
        dishCount: 1,
        likeCount: 0,
        viewerHasLiked: false,
      },
    ],
    styles: [],
    defaultView: "ranking",
  }));
  const view = await openTab();
  await view.press(view.findByText("Tried"));
  await view.settle();
  assert.match(view.text(), /You gave it/);
  assert.ok(view.findByLabel("Rated 4 out of 5"));
  assert.ok(view.findByLabel("Gold medal"));
  assert.equal(view.findByLabel("Rate Dish rated"), null);
  await view.press(view.findByLabel("Rate Dish unrated"));
  const opened = view.navigation.calls.find((call) => call.args[0] === "ReviewStack");
  assert.deepEqual(opened?.args[1], {
    screen: "ReviewMain",
    params: { venueId: "v-unrated", dishId: "unrated" },
  });
});

test("Can't decide? opens the wheel with the saved stalls, once there are two to spin", async () => {
  const view = await openTab();
  await view.press(view.findByLabel("Can't decide? Spin"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, [
    "WheelStack",
    { screen: "WheelHome", params: { fill: "saved" } },
  ]);
  await view.press(view.findByText("Lists"));
  assert.equal(view.findByLabel("Can't decide? Spin"), null);
  await cleanup();
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, favouriteDishIds: ["open"] },
  }));
  assert.equal((await openTab()).findByLabel("Can't decide? Spin"), null, "one stall is no choice");
});

test("saved stalls sort by nearest, and a stall with no place on the map comes last", async () => {
  useLocationStore.setState({ manualCoordinate: { latitude: 1.3, longitude: 103.8 } });
  const places: Record<string, Partial<VenueSummary>> = {
    far: { latitude: 1.4, longitude: 103.8 },
    nowhere: {},
    near: { latitude: 1.301, longitude: 103.8 },
  };
  stub(getHungryService().discovery, "getVenuesByIds", async (ids) =>
    ids.map((id) => venue(id, places[id])),
  );
  useStallInteractionStore.setState({
    interactions: Object.fromEntries(
      Object.keys(places).map((id, index) => [
        id,
        { stallId: id, isSaved: true, savedAt: `2026-12-0${3 - index}` } as never,
      ]),
    ),
  });
  const view = await openTab();
  await view.press(view.findByText("Stalls"));
  await view.settle();
  const order = () => view.text().match(/Stall (far|nowhere|near)(?=[A-Z#])/g);
  assert.deepEqual(order(), ["Stall far", "Stall nowhere", "Stall near"]);
  await view.press(view.findByLabel("Sort: Recent"));
  assert.equal(view.findByText("Top rated"), null, "stalls have no Hungry rating to sort by");
  await view.press(view.findByLabel("Nearest"));
  assert.deepEqual(order(), ["Stall near", "Stall far", "Stall nowhere"]);
});

const list = (id: string, ownerId: string, itemCount: number) =>
  ({
    id,
    name: `List ${id}`,
    ownerId,
    itemCount,
    type: "collection",
    visibility: "public",
    createdAt: "",
    updatedAt: "",
  }) as Portfolio;

async function openLists() {
  const portfolios = [list("mine", "user", 1), list("f1", "mei", 14), list("f2", "farid", 1)];
  usePortfolioStore.setState({
    portfolios,
    scopeIds: { mine: ["mine"], following: ["f1", "f2"], shared: [] },
    items: {},
  });
  stub(usePortfolioStore.getState(), "loadPortfolioScope", async () => undefined);
  stub(usePortfolioStore.getState(), "loadItemsForPortfolios", async () => undefined);
  const view = await renderScreen(FavouritesScreen as never, {
    name: "Favourites",
    params: { section: "lists" },
  });
  await view.settle();
  return view;
}

test("lists you follow are the same photo grid as yours, with who made each and its size", async () => {
  const asked: string[][] = [];
  stub(getHungryService().portfolio, "getPortfolioOwnerNames", async (ids) => {
    asked.push(ids);
    return { mei: "Mei Tan", farid: "Farid" };
  });
  const view = await openLists();
  assert.ok(view.findByLabel("Open list List mine, 1 saved"));
  assert.ok(view.findByLabel("New list"));

  await view.press(view.findByText("Following"));
  await view.settle();
  assert.ok(view.findByLabel("Open list List f1 by Mei Tan, 14 places"));
  assert.ok(view.findByLabel("Open list List f2 by Farid, 1 place"));
  assert.equal(view.findByLabel("New list"), null);
  assert.deepEqual(asked, [["farid", "mei"]], "the owners' names in one read");
  assert.ok(view.findByTestId("saved-lists-grid"), "a grid, not rows");
  await view.press(view.findByLabel("Find lists"));
  assert.equal(view.navigation.calls.at(-1)?.args[0], "PortfolioSearch");

  await view.press(view.findByText("Shared"));
  assert.match(view.text(), /When a friend adds you to a list/);
});

test("a kind of list that cannot be read says so and can be tried again", async () => {
  const view = await openLists();
  usePortfolioStore.setState({ scopeIds: { mine: ["mine"] } });
  let fail = true;
  stub(usePortfolioStore.getState(), "loadPortfolioScope", async () => {
    if (fail) throw new Error("offline");
    usePortfolioStore.setState({ scopeIds: { mine: ["mine"], shared: ["f1"] } });
  });
  // The page reads the action when a chip is chosen.
  await view.press(view.findByText("Shared"));
  await view.settle();
  if (view.findByText("Retry")) {
    fail = false;
    await view.press(view.findByText("Retry"));
    await view.settle();
    assert.ok(view.text().includes("List f1"));
  } else {
    assert.fail("expected Retry");
  }
});

test("lists with progress show how many you have tried, from one read of their items", async () => {
  const reads: string[][] = [];
  const item = (id: string, triedAt?: string) =>
    ({ id, checklistId: "c1", itemType: "dish", dishId: id, position: 0, triedAt }) as never;
  stub(getHungryService().checklist, "getChecklists", async () => [
    { id: "c1", userId: "user", name: "Laksa trail", createdAt: "", updatedAt: "", itemCount: 3 },
    { id: "c2", userId: "user", name: "Empty", createdAt: "", updatedAt: "", itemCount: 0 },
  ]);
  stub(getHungryService().checklist, "getChecklistItemsForChecklists", async (ids) => {
    reads.push(ids);
    return { c1: [item("a", "2026-12-01"), item("b"), item("c", "2026-12-02")], c2: [] };
  });
  useChecklistStore.setState({ checklists: [], items: {}, isLoaded: false });
  const view = await openLists();
  await view.press(view.findByText("Progress"));
  await view.settle();
  assert.ok(view.findByLabel("Open list Laksa trail, 2 of 3 tried"));
  assert.ok(view.findByLabel("Open list Empty, 0 saved"));
  assert.deepEqual(reads, [["c1", "c2"]]);
  await view.press(view.findByLabel("Open list Laksa trail, 2 of 3 tried"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["ChecklistDetail", { checklistId: "c1" }]);
});

test("SavedDishRow keeps actions horizontal when a dish has no photo", () => {
  const source = readFileSync("src/components/saved/SavedDishRow.tsx", "utf8");
  assert.match(
    source,
    /photo\s*\?\s*\{[^}]*flexDirection:\s*"row-reverse"[^}]*\}\s*:\s*\{[^}]*flexDirection:\s*"row-reverse"[^}]*\}/,
  );
});
