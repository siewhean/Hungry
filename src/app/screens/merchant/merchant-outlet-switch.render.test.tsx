// Merchant screens stay mounted as tabs. These check what stays on them when the merchant switches
// to another outlet, when the account is refreshed underneath, and while something is being saved.
// Run with `node scripts/test-render.mjs src/app/screens/merchant/merchant-outlet-switch.render.test.tsx`.

import assert from "node:assert/strict";
import { act } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { AIAssistantScreen } from "@/app/screens/merchant/AIAssistantScreen";
import { BusinessProfileEditorScreen } from "@/app/screens/merchant/BusinessProfileEditorScreen";
import { CustomerInboxScreen } from "@/app/screens/merchant/CustomerInboxScreen";
import { DishEditorScreen } from "@/app/screens/merchant/DishEditorScreen";
import { FeaturedVisitorsScreen } from "@/app/screens/merchant/FeaturedVisitorsScreen";
import { HomeBasedVerificationScreen } from "@/app/screens/merchant/HomeBasedVerificationScreen";
import { MerchantAnalyticsScreen } from "@/app/screens/merchant/MerchantAnalyticsScreen";
import { MerchantDashboardScreen } from "@/app/screens/merchant/MerchantDashboardScreen";
import { MerchantMenuScreen } from "@/app/screens/merchant/MerchantMenuScreen";
import { MerchantProfileScreen } from "@/app/screens/merchant/MerchantProfileScreen";
import { PromotionBuilderScreen } from "@/app/screens/merchant/PromotionBuilderScreen";
import { PromotionListScreen } from "@/app/screens/merchant/PromotionListScreen";
import { VerificationCentreScreen } from "@/app/screens/merchant/VerificationCentreScreen";
import { getHungryService } from "@/lib/services/serviceProvider";
import { getActiveOutlet, useMerchantStore } from "@/store/useMerchantStore";
import { cleanup, createFakeNavigation, renderScreen, type RenderResult } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import type {
  CustomerInteraction,
  DishDetail,
  MerchantAnalytics,
  MerchantOutlet,
  MerchantPromotion,
} from "@/types/domain";

type Merchant = ReturnType<typeof getHungryService>["merchant"];
const restores: (() => void)[] = [];
function stub<K extends keyof Merchant>(name: K, impl: Merchant[K]) {
  const merchant = getHungryService().merchant;
  const original = merchant[name];
  merchant[name] = impl;
  restores.push(() => {
    merchant[name] = original;
  });
}

const SECOND = "outlet-second";
const realFetch = globalThis.fetch;
const realConsoleError = console.error;

beforeEach(async () => {
  await enterScenario("merchant");
  const { account, setAccount } = useMerchantStore.getState();
  assert.ok(account);
  setAccount({
    ...account,
    outlets: [
      account.outlets[0]!,
      { ...account.outlets[0]!, id: SECOND, name: "Second stall", description: "Second words" },
    ],
  });
  console.error = () => undefined;
});

afterEach(async () => {
  await cleanup();
  while (restores.length) restores.pop()?.();
  globalThis.fetch = realFetch;
  console.error = realConsoleError;
  useMerchantStore.setState({ analyticsRange: null });
});

const outlet = () => getActiveOutlet(useMerchantStore.getState())!;
const switchOutlet = () =>
  act(async () => useMerchantStore.getState().setActiveOutlet(SECOND)) as Promise<void>;
/** The background sync: the same outlets, in new objects. */
const refreshAccount = () =>
  act(async () => {
    const { account, setAccount } = useMerchantStore.getState();
    setAccount({ ...account!, outlets: account!.outlets.map((item) => ({ ...item })) });
  }) as Promise<void>;
const field = (view: RenderResult, label: string | RegExp) =>
  view.findByLabel(label) as HTMLInputElement | HTMLTextAreaElement;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((onResolve) => (resolve = onResolve));
  return { promise, resolve };
}

async function analyticsOf(outletId: string): Promise<MerchantAnalytics> {
  return getHungryService().merchant.getAnalytics(outletId, "today");
}

test("Home never shows one outlet's numbers under another outlet's name", async () => {
  const first = outlet().id;
  const base = await analyticsOf(first);
  stub("getAnalytics", async (id) => {
    if (id !== first) throw new Error("offline");
    return { ...base, profileVisits: 4321 };
  });
  const view = await renderScreen(MerchantDashboardScreen as never, { name: "Dashboard" });
  await view.settle();
  assert.match(view.text(), /4,?321/);
  await switchOutlet();
  await view.settle();
  assert.doesNotMatch(view.text(), /4,?321/);
  assert.match(view.text(), /Unable to load dashboard/);
});

test("after a failed range change Home keeps the old numbers with their own words", async () => {
  const base = await analyticsOf(outlet().id);
  stub("getAnalytics", async (_id, range) => {
    if (range !== "today") throw new Error("offline");
    return { ...base, reviewCount: 0 };
  });
  const view = await renderScreen(MerchantDashboardScreen as never, { name: "Dashboard" });
  await view.settle();
  assert.match(view.text(), /vs yesterday/);
  assert.match(view.text(), /No reviews today/);
  await view.press(view.findByText("30 days"));
  await view.settle();
  assert.match(view.text(), /Couldn't refresh the dashboard/);
  assert.match(view.text(), /vs yesterday/);
});

test("a refresh of the account does not replace what is typed in the dish editor", async () => {
  const menu = await getHungryService().merchant.getMenu(outlet().id);
  const view = await renderScreen(DishEditorScreen as never, {
    name: "DishEditor",
    params: { dishId: menu[0]!.id },
  });
  await view.type(field(view, /^Dish name/), "Typed name");
  await refreshAccount();
  await view.settle();
  assert.equal(field(view, /^Dish name/).value, "Typed name");
});

test("a dish that loads on Retry is not an unsaved change", async () => {
  const menu = await getHungryService().merchant.getMenu(outlet().id);
  let fail = true;
  stub("getMenu", async () => {
    if (fail) throw new Error("offline");
    return menu;
  });
  const view = await renderScreen(DishEditorScreen as never, {
    name: "DishEditor",
    params: { dishId: menu[0]!.id },
  });
  fail = false;
  await view.press(view.findByText("Retry"));
  await view.settle();
  assert.equal(field(view, /^Dish name/).value, menu[0]!.name);
  await view.press(view.findByLabel(/^(Go back|Back)$/));
  assert.doesNotMatch(view.text(), /Discard changes\?/);
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
});

test("the dish form cannot be changed while it is being saved", async () => {
  const menu = await getHungryService().merchant.getMenu(outlet().id);
  const save = deferred<DishDetail>();
  stub("editDish", () => save.promise as never);
  const view = await renderScreen(DishEditorScreen as never, {
    name: "DishEditor",
    params: { dishId: menu[0]!.id },
  });
  const locked = () =>
    field(view, /^Dish name/).closest('[style*="pointer-events: none"], [class*="pointerEvents"]');
  const before = locked()?.outerHTML.slice(0, 200);
  await view.press(view.findByText(/^Save/));
  const during = locked()?.outerHTML.slice(0, 200);
  assert.notEqual(during, before);
  save.resolve(menu[0]!);
  await view.settle();
});

test("the Profile tab shows the address when there is no building, floor or unit", async () => {
  await act(async () =>
    useMerchantStore.getState().updateOutletProfile(outlet().id, {
      buildingId: undefined,
      floor: "",
      unitNumber: "",
      address: "12 Example Street",
    } as Partial<MerchantOutlet>),
  );
  const view = await renderScreen(MerchantProfileScreen as never, { name: "Profile" });
  assert.match(view.text(), /12 Example Street/);
});

test("home-based details filled in for one outlet do not follow to the next", async () => {
  const view = await renderScreen(HomeBasedVerificationScreen as never, {
    name: "HomeBasedVerification",
  });
  const name = () => view.container.querySelector("input") as HTMLInputElement;
  await view.type(name(), "Typed for the first");
  await switchOutlet();
  await view.settle();
  assert.equal(name().value, "Second stall");
});

/** The phone's photo library answers with these files. */
function pickFiles(...uris: string[]) {
  const picker = require("expo-image-picker") as Record<string, unknown>;
  const original = picker.launchImageLibraryAsync;
  picker.launchImageLibraryAsync = async () => ({
    canceled: false,
    assets: uris.map((uri) => ({ uri })),
  });
  restores.push(() => {
    picker.launchImageLibraryAsync = original;
  });
}

function setUnverified() {
  const { account, setAccount } = useMerchantStore.getState();
  setAccount({
    ...account!,
    outlets: account!.outlets.map((item) => ({
      ...item,
      verification: { ...item.verification, status: "not_started" as const, evidence: [] },
    })),
  });
}

test("a file picked for one outlet is dropped on a switch, and a sent one is not asked for again", async () => {
  setUnverified();
  pickFiles("file:///licence.jpg");
  const sentFor: string[] = [];
  stub("submitVerification", async (id) => {
    sentFor.push(id);
    return undefined as never;
  });
  stub("getMerchantAccount", async () => {
    throw new Error("offline");
  });
  const view = await renderScreen(VerificationCentreScreen as never, {
    name: "VerificationCentre",
  });
  await view.press(view.findByLabel("Document photo"));
  assert.ok(view.findByText("Submit for review"));
  await switchOutlet();
  await view.settle();
  assert.ok(!view.findByText("Submit for review"));

  await view.press(view.findByLabel("Document photo"));
  await view.press(view.findByText("Submit for review"));
  await view.settle();
  assert.deepEqual(sentFor, [SECOND]);
  assert.doesNotMatch(view.text(), /offline/);
});

test("home-based details that were sent leave the screen, also when the refresh after it fails", async () => {
  setUnverified();
  pickFiles("file:///1.jpg", "file:///2.jpg", "file:///3.jpg", "file:///4.jpg");
  stub("updateBusinessProfile", async () => outlet());
  let sent = 0;
  stub("submitVerification", async () => {
    sent += 1;
    return undefined as never;
  });
  stub("getMerchantAccount", async () => {
    throw new Error("offline");
  });
  const view = await renderScreen(HomeBasedVerificationScreen as never, {
    name: "HomeBasedVerification",
  });
  await view.press(view.findByLabel(/^(Add|Attach|Upload).*photo/i));
  await view.press(view.findByLabel(/^I acknowledge/));
  await view.press(view.findByText("Submit verification"));
  await view.settle();
  assert.equal(sent, 1);
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
  assert.doesNotMatch(view.text(), /offline/);
  // The tab stays mounted: the button works again on a later visit.
  await view.press(view.findByText("Submit verification"));
  assert.equal(sent, 2);
});

function promotion(id: string, title: string): MerchantPromotion {
  return {
    id,
    outletId: outlet().id,
    title,
    description: "Words",
    startDate: new Date(Date.now() - 86_400_000).toISOString(),
    endDate: new Date(Date.now() + 86_400_000 * 5).toISOString(),
    status: "active",
    targetAudience: ["nearby_users"],
    createdAt: new Date().toISOString(),
  } as MerchantPromotion;
}

test("a slow promotions list for the outlet left behind never shows", async () => {
  const first = outlet().id;
  const slow = deferred<MerchantPromotion[]>();
  const late = promotion("p1", "First outlet deal");
  const current = promotion("p2", "Second outlet deal");
  stub("getPromotions", (id) => (id === first ? slow.promise : Promise.resolve([current])));
  const view = await renderScreen(PromotionListScreen as never, { name: "PromotionList" });
  await switchOutlet();
  await view.settle();
  assert.match(view.text(), /Second outlet deal/);
  await act(async () => slow.resolve([late]));
  await view.settle();
  assert.doesNotMatch(view.text(), /First outlet deal/);
  assert.match(view.text(), /Second outlet deal/);
});

test("the promotion builder keeps typed words through an account refresh and saves one promotion", async () => {
  const calls: string[] = [];
  stub("createPromotion", async (_id, promo) => {
    calls.push("create");
    return { ...promo, id: "promo-new", outletId: outlet().id, createdAt: "" } as never;
  });
  stub("updatePromotion", async (id, promo) => {
    calls.push(`update ${id}`);
    return { ...promo, id } as never;
  });
  const view = await renderScreen(PromotionBuilderScreen as never, { name: "PromotionBuilder" });
  await view.type(field(view, "Promotion title *"), "Lunch deal");
  await view.type(field(view, "Description *"), "Free drink");
  await view.press(view.findByText("New item"));
  await refreshAccount();
  await view.settle();
  assert.equal(field(view, "Promotion title *").value, "Lunch deal");
  await view.press(view.findByText("Save as draft"));
  await view.press(view.findByText("Save as draft"));
  assert.deepEqual(calls, ["create", "update promo-new"]);
});

test("a slow tip list for the outlet left behind never shows, and an empty one claims nothing", async () => {
  const first = outlet().id;
  const slow = deferred<never[]>();
  stub("getAIInsights", (id) => (id === first ? slow.promise : Promise.resolve([])));
  const view = await renderScreen(AIAssistantScreen as never, { name: "AIAssistant" });
  await switchOutlet();
  await view.settle();
  assert.match(view.text(), /No tips right now/);
  assert.doesNotMatch(view.text(), /Your reviews are answered/);
  await act(async () =>
    slow.resolve([
      { id: "tip", type: "menu", title: "First outlet tip", description: "" } as never,
    ]),
  );
  await view.settle();
  assert.doesNotMatch(view.text(), /First outlet tip/);
});

function review(index: number): CustomerInteraction {
  return {
    id: `review-${index}`,
    outletId: outlet().id,
    type: "review",
    authorName: `Reviewer ${index}`,
    rating: 4,
    text: `Review text ${index}`,
    tags: [],
    createdAt: new Date(Date.UTC(2026, 9, 20) - index * 60_000).toISOString(),
    sentiment: "positive",
  } as CustomerInteraction;
}

test("coming back to the inbox drops reviews that are gone and shows an edited one", async () => {
  let rows = [review(1), review(2)];
  stub("getInbox", async () => rows);
  const navigation = createFakeNavigation();
  const listeners: [string, () => void][] = [];
  let focused = true;
  Object.assign(navigation, {
    isFocused: () => focused,
    addListener: (type: string, listener: () => void) => {
      listeners.push([type, listener]);
      return () => undefined;
    },
  });
  const view = await renderScreen(CustomerInboxScreen as never, {
    name: "CustomerInbox",
    navigation,
  });
  const comeBack = async () => {
    for (const type of ["blur", "focus"]) {
      focused = type === "focus";
      await act(async () =>
        listeners.filter(([name]) => name === type).forEach(([, listener]) => listener()),
      );
    }
    await view.settle();
  };
  assert.match(view.text(), /Review text 1/);
  rows = [{ ...review(1), text: "Edited words" }];
  await comeBack();
  assert.match(view.text(), /Edited words/);
  assert.doesNotMatch(view.text(), /Review text 2/);
  rows = [];
  await comeBack();
  assert.doesNotMatch(view.text(), /Edited words/);
});

test("a reply cannot be changed while it is being sent", async () => {
  const sending = deferred<never>();
  stub("getInbox", async () => [review(1)]);
  stub("replyToInteraction", () => sending.promise);
  const view = await renderScreen(CustomerInboxScreen as never, { name: "CustomerInbox" });
  await view.press(view.findByText("Reply"));
  await view.type(field(view, "Your public reply"), "Thank you");
  assert.equal(field(view, "Your public reply").readOnly, false);
  await view.press(view.findByText(/^Send/));
  assert.equal(field(view, "Your public reply").readOnly, true);
});

async function saveProfile(edit: (view: RenderResult) => Promise<void>) {
  let sent: Partial<MerchantOutlet> | undefined;
  stub("updateBusinessProfile", async (_id, updates) => {
    sent = updates;
    return { ...outlet(), ...updates };
  });
  const view = await renderScreen(BusinessProfileEditorScreen as never, {
    name: "BusinessProfileEditor",
  });
  await edit(view);
  await view.press(view.findByText("Save profile"));
  await view.settle();
  assert.ok(sent, "the profile was saved");
  return sent;
}

test("saving the profile sends opening hours only when they were changed", async () => {
  const sent = await saveProfile((view) => view.type(field(view, "Description"), "New words"));
  assert.equal(sent.description, "New words");
  assert.ok(!("openingSchedule" in sent) && !("operatingHours" in sent));
});

test("an address found for a postal code that was changed meanwhile is dropped", async () => {
  const lookup = deferred<Response>();
  globalThis.fetch = (() => lookup.promise) as typeof fetch;
  const view = await renderScreen(BusinessProfileEditorScreen as never, {
    name: "BusinessProfileEditor",
  });
  const postal = () => field(view, /^Postal code/);
  await view.type(postal(), "560123");
  await view.press(view.findByText(/^(Find|Look up)/));
  await view.type(postal(), "560999");
  await act(async () =>
    lookup.resolve({
      ok: true,
      json: async () => ({
        results: [
          { POSTAL: "560123", ADDRESS: "WRONG ROAD", LATITUDE: "1.36", LONGITUDE: "103.84" },
        ],
      }),
    } as Response),
  );
  await view.settle();
  assert.ok(!Array.from(document.querySelectorAll("input")).some((el) => /WRONG/i.test(el.value)));
});

test("Discard puts the saved profile back in the form", async () => {
  const saved = outlet().description ?? "";
  const view = await renderScreen(BusinessProfileEditorScreen as never, {
    name: "BusinessProfileEditor",
  });
  await view.type(field(view, "Description"), "Never mind");
  await view.press(view.findByLabel(/^(Go back|Back)$/));
  await view.press(view.findByText("Discard"));
  assert.equal(view.navigation.calls.at(-1)?.method, "goBack");
  assert.equal(field(view, "Description").value, saved);
});

test("a pin that lands after switching outlets stays out of the new outlet's list", async () => {
  const pinning = deferred<never>();
  let pinCalls = 0;
  const candidate = (id: string) =>
    ({
      reviewId: id,
      authorName: `Diner ${id}`,
      reviewText: "Good",
      visitedAt: "2026-10-01T00:00:00Z",
    }) as never;
  stub("listPopularVisitorPins", async () => []);
  stub("listPopularVisitorCandidates", async () => [candidate("a"), candidate("b")]);
  stub("pinPopularVisitor", () => {
    pinCalls += 1;
    return pinning.promise;
  });
  const view = await renderScreen(FeaturedVisitorsScreen as never, { name: "FeaturedVisitors" });
  const pins = () =>
    (Array.from(document.querySelectorAll('[role="button"]')) as HTMLElement[]).filter(
      (el) => el.textContent === "Pin",
    );
  assert.equal(pins().length, 2);
  await view.press(pins()[0]!);
  await view.press(pins().at(-1)!);
  assert.equal(pinCalls, 1, "one change at a time");
  await switchOutlet();
  await view.settle();
  await act(async () =>
    pinning.resolve({
      id: "pin-1",
      reviewId: "a",
      authorName: "Diner a",
      reviewText: "Good",
      visitedAt: "2026-10-01T00:00:00Z",
    } as never),
  );
  await view.settle();
  assert.match(view.text(), /0\/6 active/);
});

test("a second tap on the sold-out switch waits for the first to finish", async () => {
  const [base] = await getHungryService().merchant.getMenu(outlet().id);
  const calls: boolean[] = [];
  const first = deferred<never>();
  stub("getMenu", async () => [{ ...base!, availabilityFlags: [] }]);
  stub("toggleSoldOut", (_outlet, _dish, soldOut) => {
    calls.push(Boolean(soldOut));
    return first.promise;
  });
  const navigation = createFakeNavigation();
  navigation.addListener = ((_type: string, listener: () => void) => {
    listener();
    return () => undefined;
  }) as never;
  const view = await renderScreen(MerchantMenuScreen as never, { name: "Menu", navigation });
  await view.settle();
  const toggle = () =>
    (view.container.querySelector('[role="switch"]') ??
      view.container.querySelector('input[type="checkbox"]')) as HTMLElement;
  await act(async () => toggle().click());
  await act(async () => toggle().click());
  assert.deepEqual(calls, [true]);
});

test("Performance shows a change that rounds to nothing as 0%, without a direction", async () => {
  const base = await analyticsOf(outlet().id);
  stub("getAnalytics", async () => ({
    ...base,
    profileVisits: 1001,
    menuViews: 999,
    previousPeriodComparison: {
      ...base.previousPeriodComparison,
      profileVisits: 1000,
      menuViews: 1000,
    },
  }));
  const view = await renderScreen(MerchantAnalyticsScreen as never, { name: "Analytics" });
  await view.settle();
  assert.doesNotMatch(view.text(), /[+-]0%/);
  assert.match(view.text(), /0%/);
});
