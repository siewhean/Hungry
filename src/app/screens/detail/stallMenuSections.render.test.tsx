// The stall page's menu sections (owner request): every stall's menu shows in its sections,
// with a header per section and a bar to jump between them. Run with `npm run test:render`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";

import { StallDetailScreen } from "@/app/screens/detail/StallDetailScreen";
import {
  getDataRepository,
  getServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { HungryService } from "@/lib/services/types";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { cleanup, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type { DishDetail, VenueSummary } from "@/types/domain";

const STALL = "venue-tian-tian";
const baseProvider = getServiceProvider();

beforeEach(async () => {
  await enterScenario("user");
  useStallInteractionStore.getState()._reset();
});

afterEach(async () => {
  await cleanup();
  setServiceProvider(baseProvider);
});

function stallWithMenu(
  venueOverrides: Partial<VenueSummary>,
  dishOverrides: Partial<DishDetail>[],
): { venue: VenueSummary; dishes: DishDetail[] } {
  const repo = getDataRepository();
  const venue = repo.getVenueById(STALL);
  const [template] = repo.listDishesByVenue(STALL);
  assert.ok(venue && template, "mock stall has a menu");
  const dishes = dishOverrides.map(
    (overrides, index) =>
      ({
        ...template,
        id: `section-dish-${index}`,
        mustOrder: false,
        availabilityFlags: [],
        dietaryFlags: [],
        foodTypeTag: undefined,
        ...overrides,
      }) as DishDetail,
  );
  const live = { ...venue, dietaryTags: undefined, ...venueOverrides };
  const discovery: Partial<HungryService["discovery"]> = {
    getVenue: async () => live,
    listDishesByVenue: async () => dishes,
    getVenueOpeningSchedule: async () => undefined,
    getPublicMerchantProfile: async () => undefined,
  };
  const service = {
    ...baseProvider.service,
    discovery: { ...baseProvider.service.discovery, ...discovery },
  };
  setServiceProvider({ ...baseProvider, mode: "supabase", service });
  return { venue: live, dishes };
}

const openStall = () =>
  renderScreen(StallDetailScreen as never, { name: "StallDetail", params: { venueId: STALL } });

const MENU = [
  { name: "Teh Tarik", foodTypeTag: "Kopi & Teh" },
  { name: "Kopi O", foodTypeTag: "Kopi & Teh" },
  { name: "Kaya Toast Set", foodTypeTag: "Kaya Toast", mustOrder: true },
  { name: "Half-boiled Eggs", foodTypeTag: "Egg Dishes" },
  { name: "Signature Laksa", availabilityFlags: ["section:House specials"] },
];

test("the menu shows in its sections, each under a header with its size, Popular first", async () => {
  stallWithMenu({}, MENU);
  const view = await openStall();
  const headers = Array.from(
    view.container.querySelectorAll('[data-testid^="stall-menu-section-"][role="heading"]'),
  ).map((element) => element.getAttribute("aria-label"));
  assert.deepEqual(headers, [
    "Popular, 1 dish",
    "House specials, 1 dish",
    "Kopi & Teh, 2 dishes",
    "Egg Dishes, 1 dish",
    "Kaya Toast, 1 dish",
  ]);
  // The must-order dish is in Popular and in its own section, without a key clash.
  assert.equal(view.container.querySelectorAll('[aria-label^="Kaya Toast Set"]').length, 2);
});

test("the section bar lists every section and marks the one tapped as selected", async () => {
  stallWithMenu({}, MENU);
  const view = await openStall();
  const bar = view.findByTestId("stall-menu-section-bar");
  assert.ok(bar, "a bar once there are two or more sections");
  const tabs = Array.from(bar.querySelectorAll('[role="tab"]'));
  assert.deepEqual(
    tabs.map((tab) => tab.getAttribute("aria-label")),
    ["Popular", "House specials", "Kopi & Teh", "Egg Dishes", "Kaya Toast"],
  );
  assert.equal(tabs[0].getAttribute("aria-selected"), "true");
  await view.press(tabs[2] as HTMLElement);
  const after = Array.from(
    view.findByTestId("stall-menu-section-bar")!.querySelectorAll('[role="tab"]'),
  );
  assert.equal(after[2].getAttribute("aria-selected"), "true");
  assert.equal(after[0].getAttribute("aria-selected"), "false");
});

test("one section shows no bar and no headers", async () => {
  stallWithMenu({}, [
    { name: "Teh Tarik", foodTypeTag: "Kopi & Teh" },
    { name: "Kopi O", foodTypeTag: "Kopi & Teh" },
  ]);
  const view = await openStall();
  assert.ok(view.findByText("Teh Tarik"));
  assert.equal(view.findByTestId("stall-menu-section-bar"), null);
  assert.equal(view.container.querySelectorAll('[data-testid^="stall-menu-section-"]').length, 0);
});

test("search keeps the sections, built from the dishes that match", async () => {
  stallWithMenu({}, [
    ...MENU,
    ...Array.from({ length: 20 }, (_, index) => ({
      name: `Kopi Special ${index + 1}`,
      foodTypeTag: "Kopi & Teh",
    })),
  ]);
  const view = await openStall();
  await view.type(view.findByLabel("Search this menu"), "teh");
  const headers = Array.from(
    view.container.querySelectorAll('[data-testid^="stall-menu-section-"][role="heading"]'),
  );
  // Only "Teh Tarik" matches: one section left, so no headers and no bar.
  assert.equal(headers.length, 0);
  assert.ok(view.findByText("Teh Tarik"));
  assert.equal(view.findByText("Kopi O"), null);
});

test("H1: the green tag comes only from the stall's own MUIS tag", async () => {
  stallWithMenu({ dietaryTags: ["halal"] }, MENU);
  const certified = await openStall();
  assert.ok(certified.findByLabel("Halal certified by MUIS"));
  assert.match(certified.text(), /Halal certified/);
  await cleanup();

  // Every food dish marked halal is a softer note, never the certified tag.
  stallWithMenu({}, [
    { name: "Nasi Lemak", dietaryFlags: ["halal"] },
    { name: "Mee Rebus", dietaryFlags: ["halal"] },
    { name: "Satay", dietaryFlags: ["halal"] },
    { name: "Teh Tarik" },
  ]);
  const dishesOnly = await openStall();
  assert.equal(dishesOnly.findByTestId("stall-halal-tag"), null);
  assert.ok(dishesOnly.findByTestId("stall-halal-dishes-note"));
  assert.match(dishesOnly.text(), /All listed dishes halal/);
});

test("M3/M4: the jump pills say which is selected, and Share is not repeated in the actions", async () => {
  stallWithMenu({}, MENU);
  const view = await openStall();
  assert.equal(view.findByLabel("Jump to Overview")?.getAttribute("aria-selected"), "true");
  assert.equal(view.findByLabel("Jump to Menu")?.getAttribute("aria-selected"), "false");
  assert.equal(view.findByLabel(/^Share Tian Tian/), null, "Share lives in the top bar only");
});
