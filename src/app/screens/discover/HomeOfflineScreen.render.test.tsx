// The offline Home page (HomeOfflineScreen): what Home shows when the live feed can't load.
// Run with `node scripts/test-render.mjs <file>`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import test, { afterEach, beforeEach } from "node:test";

import { HOME_OFFLINE_COPY, HomeOfflineScreen } from "@/app/screens/discover/HomeOfflineScreen";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { cleanup, render } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

function setSavedDishes(ids: string[]) {
  useProfileStore.setState((state) => ({
    profile: { ...state.profile, favouriteDishIds: ids },
  }));
}

beforeEach(async () => {
  await enterScenario("user");
  useUIStore.setState({ isOffline: false });
  setSavedDishes([]);
});

afterEach(async () => {
  await cleanup();
  useUIStore.setState({ isOffline: false });
});

test("with the phone online it says Hungry can't be reached and Try again retries", async () => {
  let retries = 0;
  const view = await render(createElement(HomeOfflineScreen, { onRetry: () => (retries += 1) }));

  assert.match(view.text(), new RegExp(HOME_OFFLINE_COPY.unreachable.title));
  assert.doesNotMatch(view.text(), /Saved on this phone|Your saved dishes|From your last visit/);
  await view.press(view.findByTestId("home-offline-retry"));
  assert.equal(retries, 1);
});

test("with no connection it says so, and coming back online retries without a tap", async () => {
  useUIStore.setState({ isOffline: true });
  let retries = 0;
  const view = await render(createElement(HomeOfflineScreen, { onRetry: () => (retries += 1) }));

  assert.match(view.text(), /You're offline/);
  assert.equal(retries, 0);
  await act(async () => useUIStore.setState({ isOffline: false }));
  await view.settle();
  assert.equal(retries, 1, "reconnecting tries the live Home");
  assert.match(view.text(), /Can't reach Hungry/);
});

test("saved dishes stay in reach while live discovery is unavailable", async () => {
  setSavedDishes(["d1", "d2"]);
  const view = await render(createElement(HomeOfflineScreen, { onRetry: () => undefined }));

  assert.match(view.text(), /Your saved dishes/);
  assert.match(view.text(), /2 dishes, may need a connection/);
  assert.doesNotMatch(view.text(), /on this phone/, "only the list of ids is kept offline");
  await view.press(view.findByLabel("Your saved dishes, 2 saved"));
  assert.deepEqual(view.navigation.calls.at(-1)?.args, ["Favourites", { section: "dishes" }]);
});

test("Try again sits right under the message, above the saved dishes", async () => {
  setSavedDishes(["d1"]);
  const view = await render(createElement(HomeOfflineScreen, { onRetry: () => undefined }));
  const text = view.text();
  const body = text.indexOf(HOME_OFFLINE_COPY.unreachable.body);
  const retry = text.indexOf("Try again");
  const saved = text.indexOf("Your saved dishes");
  assert.ok(body >= 0 && retry > body, "the button follows the message");
  assert.ok(saved > retry, "saved dishes come after the button");
});

test("the offline page is one fixed screen: it cannot scroll or pull to refresh", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src/app/screens/discover/HomeOfflineScreen.tsx"),
    "utf8",
  );
  assert.doesNotMatch(source, /ScrollView|RefreshControl/);
  // The floating tab bar must not cover the button.
  assert.match(source, /tabBarBottomPadding/);
});
