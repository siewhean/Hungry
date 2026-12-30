// What happens in onboarding when a person goes back, waits on the phone or changes an answer.
// Run with `npm run test:render`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test, { afterEach, beforeEach } from "node:test";
import { act, createElement } from "react";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { NEUTRAL_TASTE_VECTOR } from "@/constants/taste";
import { getCatalogRawService } from "@/lib/services/serviceProvider";
import { dishes as MOCK_DISHES } from "@/lib/services/mock/data";
import { useLocationStore } from "@/store/useLocationStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useOnboardingDraftStore } from "@/store/useOnboardingDraftStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, createFakeNavigation, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";
import { FoodOpennessScreen } from "./FoodOpennessScreen";
import { LocationPermissionScreen } from "./LocationPermissionScreen";
import { ManualLocationPickerScreen } from "./ManualLocationPickerScreen";
import { OnboardingAreasScreen } from "./OnboardingAreasScreen";
import { OnboardingLoadingScreen } from "./OnboardingLoadingScreen";
import { OnboardingMealTimesScreen } from "./OnboardingMealTimesScreen";
import { OnboardingPriceScreen } from "./OnboardingPriceScreen";
import { ResultDishPhoto } from "./ResultDishCard";
import { TasteQuizScreen } from "./TasteQuizScreen";
import { clearOnboardingDishPool, loadOnboardingDishPool } from "./tastePicks";

// The flow people get: the one bar and the price step of its own.
(FEATURE_FLAGS as unknown as Record<string, boolean>).sliderOnboardingEnabled = true;

const location = useLocationStore.getState();
const realFetch = globalThis.fetch;

beforeEach(async () => {
  clearOnboardingDishPool();
  useOnboardingAnswersStore.getState().reset();
  useOnboardingDraftStore.getState().clearDraft();
  usePreferenceV3Store.getState().resetPreferences();
  useLocationStore.getState().resetLocationState();
  useUIStore.setState({ toast: null } as never);
  await enterScenario("guest");
  setProfile({ dietaryPreferences: [], maxDishBudget: undefined });
});
afterEach(async () => {
  await cleanup();
  useLocationStore.setState({
    clearManualLocation: location.clearManualLocation,
    grantLocation: location.grantLocation,
  });
  globalThis.fetch = realFetch;
});

const profile = () => useProfileStore.getState().profile;
const setProfile = (patch: Partial<ReturnType<typeof profile>>) =>
  useProfileStore.setState((state) => ({ profile: { ...state.profile, ...patch } }));

/** Remembers the screen's focus listeners, so a test can come back to it from the next step. */
function focusableNavigation() {
  const listeners = new Set<() => void>();
  const navigation = createFakeNavigation();
  navigation.addListener = ((name: string, listener: () => void) => {
    if (name !== "focus") return () => undefined;
    listeners.add(listener);
    return () => listeners.delete(listener);
  }) as never;
  return { navigation, focus: () => act(async () => listeners.forEach((listener) => listener())) };
}

test("a swipe never hands PanResponder a native Animated.event, which it cannot call", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/(?<!\.test)\.tsx?$/.test(entry.name)) {
        if (/onPanResponder\w+:\s*Animated\.event\(/.test(readFileSync(path, "utf8")))
          offenders.push(path);
      }
    }
  };
  walk("src");
  assert.deepEqual(offenders, []);
});

test("the openness step gives its progress bar the rest of the header row", async () => {
  const view = await renderScreen(FoodOpennessScreen as never, {
    name: "FoodOpenness",
    params: { mode: "onboarding" },
  });
  const bar = view.container.querySelector('[role="progressbar"]');
  assert.match(bar?.parentElement?.getAttribute("style") ?? "", /flex: 1/);
});

test("a photo that failed does not hide the next dish's photo", async () => {
  const [first, second] = MOCK_DISHES.filter((dish) => dish.imageUrl);
  const show = (dish: typeof first) => createElement(ResultDishPhoto, { dish: dish!, height: 100 });
  const view = await render(show(first));
  const photo = () =>
    view.container.querySelector(`[data-stub="expo-image.Image"][data-uri]`) as
      | (Element & { __triggerError?: () => void })
      | null;
  assert.equal(photo()?.getAttribute("data-uri"), first!.imageUrl);
  await act(async () => photo()?.__triggerError?.());
  assert.notEqual(photo()?.getAttribute("data-uri"), first!.imageUrl);
  await view.rerender(show({ ...second!, imageUrl: "https://example.sg/next.jpg" }));
  assert.equal(photo()?.getAttribute("data-uri"), "https://example.sg/next.jpg");
});

async function rankDishes() {
  const view = await renderScreen(OnboardingLoadingScreen, { name: "OnboardingLoading" });
  await view.settle();
  assert.ok(view.navigation.calls.some((call) => call.args[0] === "OnboardingResults"));
  await view.unmount();
  return profile().tasteVector;
}

test("ranking again after Back does not count the same hearts twice", async () => {
  setProfile({ tasteVector: { ...NEUTRAL_TASTE_VECTOR } });
  const pool = await loadOnboardingDishPool();
  const answers = useOnboardingAnswersStore.getState();
  for (const dish of pool.slice(0, 3)) answers.toggleLikedDish(dish.id);
  const once = await rankDishes();
  assert.notDeepEqual(once, NEUTRAL_TASTE_VECTOR);
  assert.deepEqual(await rankDishes(), once);

  // A heart taken back is taken back from the taste too.
  for (const dish of pool.slice(0, 3)) answers.toggleLikedDish(dish.id);
  assert.deepEqual(await rankDishes(), NEUTRAL_TASTE_VECTOR);
});

test("a hearted dish still counts when the budget asked afterwards leaves it out", async () => {
  setProfile({ tasteVector: { ...NEUTRAL_TASTE_VECTOR } });
  const pool = await loadOnboardingDishPool();
  const dearest = [...pool].sort((left, right) => right.price - left.price)[0]!;
  useOnboardingAnswersStore.getState().toggleLikedDish(dearest.id);
  setProfile({ maxDishBudget: dearest.price - 0.5 });
  assert.ok(!(await loadOnboardingDishPool()).some((dish) => dish.id === dearest.id));
  await rankDishes();
  assert.ok(usePreferenceV3Store.getState().state.likedDishIds.includes(dearest.id));
});

test("meal times promises picks for lunch and dinner only", async () => {
  const view = await renderScreen(OnboardingMealTimesScreen, { name: "OnboardingMealTimes" });
  assert.match(view.text(), /I can send lunch and dinner picks about 45 minutes before/);
});

test("usual areas opened from Settings change on Save, not on Back", async () => {
  const answers = useOnboardingAnswersStore.getState;
  const open = () =>
    renderScreen(OnboardingAreasScreen, {
      name: "OnboardingAreas",
      params: { mode: "settings" as const },
    });
  const areas = (view: Awaited<ReturnType<typeof open>>) =>
    Array.from(view.container.querySelectorAll('[aria-label^="Area "]')) as HTMLElement[];

  const left = await open();
  await left.press(areas(left)[0]!);
  assert.deepEqual(answers().usualAreaIds, []);
  await left.press(left.findByLabel("Back"));
  await left.unmount();
  assert.deepEqual(answers().usualAreaIds, []);

  const saved = await open();
  for (const area of areas(saved).slice(0, 4)) await saved.press(area);
  assert.match(saved.text(), /Pick up to 3\. Tap one to swap it\./);
  await saved.press(saved.findByText("Save"));
  assert.equal(answers().usualAreaIds.length, 3);
  const before = answers().usualAreaIds;
  await saved.unmount();

  // Swapping one of three works too: the old one goes before the new one comes.
  const swapped = await open();
  await swapped.press(areas(swapped)[0]!);
  await swapped.press(areas(swapped)[3]!);
  await swapped.press(swapped.findByText("Save"));
  assert.equal(answers().usualAreaIds.length, 3);
  assert.ok(!answers().usualAreaIds.includes(before[0]!));
});

const SEARCH_LABEL = "Search for an area, mall, hawker centre or address";
const openPicker = () =>
  renderScreen(ManualLocationPickerScreen as never, {
    name: "ManualLocationPicker",
    params: { mode: "onboarding" },
  });

test("places are searched by name even while the address service hangs", async () => {
  const catalog = getCatalogRawService();
  const originalList = catalog.listPlaces;
  const asked: unknown[] = [];
  globalThis.fetch = (() => new Promise(() => undefined)) as typeof fetch;
  catalog.listPlaces = (async (options: unknown) => {
    asked.push(options);
    return [];
  }) as typeof catalog.listPlaces;
  try {
    const view = await openPicker();
    await view.type(view.findByLabel(SEARCH_LABEL), "Maxwell");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await view.settle();
    assert.deepEqual(asked, [{ query: "Maxwell", limit: 5 }]);
  } finally {
    catalog.listPlaces = originalList;
  }
});

test("use my current location stays on the picker when the phone finds no fix", async () => {
  let fixAt: number | undefined;
  useLocationStore.setState({
    permission: "granted",
    clearManualLocation: async () => {
      useLocationStore.setState({ lastLocationFixAt: fixAt });
    },
  });
  const view = await openPicker();
  await view.press(view.findByLabel("Use my current location"));
  assert.equal(view.navigation.calls.length, 0);
  assert.match(
    JSON.stringify(useUIStore.getState().toast),
    /We couldn't find where you are\. Search for an area instead\./,
  );
  fixAt = Date.now();
  await view.press(view.findByLabel("Use my current location"));
  assert.equal(view.navigation.calls.at(-1)?.method, "navigate");
});

test("while the phone looks for a fix, an area cannot be picked and Back is not undone", async () => {
  let found!: (granted: boolean) => void;
  useLocationStore.setState({
    manualLocation: undefined,
    grantLocation: () => new Promise<boolean>((resolve) => (found = resolve)),
  });
  const navigation = createFakeNavigation();
  let focused = true;
  navigation.isFocused = (() => focused) as never;
  const view = await renderScreen(LocationPermissionScreen as never, {
    name: "LocationPermission",
    navigation,
  });
  await view.press(view.findByText("Allow location"));
  await view.press(view.findByText("Pick my area instead"));
  assert.equal(navigation.calls.length, 0);
  await view.press(view.findByLabel("Back to welcome"));
  focused = false;
  found(true);
  await view.settle();
  assert.deepEqual(
    navigation.calls.map((call) => call.method),
    ["goBack"],
  );
});

test("going back to the diet step keeps the budget picked after it", async () => {
  useOnboardingDraftStore.getState().rememberRoute("DietaryPreferences");
  const { navigation, focus } = focusableNavigation();
  const view = await renderScreen(TasteQuizScreen as never, {
    name: "DietaryPreferences",
    params: { mode: "onboarding", initialPhase: "dietary" },
    navigation,
  });
  await view.press(view.findByText("Continue"));
  setProfile({ maxDishBudget: 6 });
  const price = await renderScreen(OnboardingPriceScreen, { name: "OnboardingPrice" });
  // The price step is on top of the diet step, so the last Continue on the page is its own.
  const buttons = Array.from(price.container.querySelectorAll('[role="button"]'));
  await price.press(buttons.find((el) => el.textContent === "Continue") as HTMLElement);
  await price.unmount();
  const picked = profile().maxDishBudget;
  assert.notEqual(picked, undefined);

  await focus();
  await view.press(view.findByLabel("Dietary preference Vegan"));
  await view.press(view.findByText("Continue"));
  assert.equal(profile().maxDishBudget, picked);
  assert.equal(useOnboardingDraftStore.getState().dietary?.maxDishBudget, picked);
});

test("un-ticking a diet takes back the ingredients it avoided, but not a disliked dish's", async () => {
  const { navigation, focus } = focusableNavigation();
  const view = await renderScreen(TasteQuizScreen as never, {
    name: "DietaryPreferences",
    params: { mode: "onboarding", initialPhase: "dietary" },
    navigation,
  });
  const avoided = () => Object.keys(usePreferenceV3Store.getState().state.penalties.avoidedTokens);
  await view.press(view.findByLabel("Dietary preference Vegan"));
  await view.press(view.findByText("Continue"));
  assert.ok(avoided().includes("beef") && avoided().includes("pork"));
  usePreferenceV3Store.getState().recordFeedback(MOCK_DISHES[0]!, {
    action: "dislike",
    reason: "ingredient",
    avoidTokens: ["pork"],
  });

  await focus();
  await view.press(view.findByLabel("Dietary preference Vegan"));
  await view.press(view.findByText("Continue"));
  assert.deepEqual(profile().dietaryPreferences, []);
  assert.ok(!avoided().includes("beef"));
  assert.ok(avoided().includes("pork"));
});
