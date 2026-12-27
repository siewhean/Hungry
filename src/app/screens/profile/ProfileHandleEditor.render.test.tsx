// The handle field on Edit profile: a placeholder while it loads, Retry after a failure.
// Run with `node scripts/test-render.mjs src/app/screens/profile/ProfileHandleEditor.render.test.tsx`.

import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { installFakeSupabase } from "@/test/supabase/appClient";

const installed = installFakeSupabase();

/** One read of user_profiles waits here until the test answers it. */
let answer: (result: { data: { handle: string } | null; error: Error | null }) => void = () =>
  undefined;

async function openEditor() {
  const { cleanup, render } = await import("@/test/render");
  const { getSupabaseClient, setConfiguredDataSource } =
    await import("@/lib/services/supabase/client");
  const { ProfileHandleEditor } = await import("@/app/screens/profile/ProfileHandleEditor");
  setConfiguredDataSource("supabase");
  const client = getSupabaseClient();
  assert.ok(client && installed);
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: () => new Promise((resolve) => (answer = resolve)),
  };
  client.from = (() => query) as never;
  cleanupRender = cleanup;
  return render(createElement(ProfileHandleEditor, { userId: "user-1" }));
}
let cleanupRender: () => Promise<void> = async () => undefined;
afterEach(async () => {
  await cleanupRender();
});

test("the handle field shows it is loading, then fails with Retry, then shows the handle", async () => {
  const view = await openEditor();
  assert.ok(view.findByLabel("Loading your handle"));

  answer({ data: null, error: new Error("offline") });
  await view.settle();
  assert.equal(view.findByLabel("Loading your handle"), null);
  await view.press(view.findByText("Retry"));
  assert.ok(view.findByLabel("Loading your handle"), "Retry shows progress too");

  answer({ data: { handle: "weiming" }, error: null });
  await view.settle();
  assert.equal(view.findByLabel("Loading your handle"), null);
  assert.equal((view.findByLabel("Public handle") as HTMLInputElement).value, "weiming");
});

test("a handle typed while another is being saved is kept", async () => {
  const view = await openEditor();
  answer({ data: { handle: "weiming" }, error: null });
  await view.settle();
  const { getSupabaseClient } = await import("@/lib/services/supabase/client");
  let saved: (value: unknown) => void = () => undefined;
  getSupabaseClient()!.rpc = (() => new Promise((resolve) => (saved = resolve))) as never;
  const input = () => view.findByLabel("Public handle") as HTMLInputElement;
  await view.type(input(), "first_try");
  await view.press(view.findByText("Save handle"));
  await view.type(input(), "second_try");
  saved({ data: "saved", error: null });
  await view.settle();
  assert.ok(view.findByText("Handle saved."));
  assert.equal(input().value, "second_try");
});

test("Profile shows a handle saved in Edit profile when you come back to it", async () => {
  const { act } = await import("react");
  const { cleanup, createFakeNavigation, renderScreen } = await import("@/test/render");
  const { enterScenario } = await import("@/test/render/sessions");
  const { getSupabaseClient } = await import("@/lib/services/supabase/client");
  const { ProfileHomeScreen } = await import("@/app/screens/profile/ProfileHomeScreen");
  cleanupRender = cleanup;
  await enterScenario("user");
  let handle = "old_name";
  const query = {
    select: () => query,
    eq: () => query,
    maybeSingle: async () => ({ data: { handle }, error: null }),
  };
  getSupabaseClient()!.from = (() => query) as never;
  const listeners = new Map<string, Set<() => void>>();
  let focused = true;
  const navigation = Object.assign(createFakeNavigation(), {
    isFocused: () => focused,
    addListener: (event: string, callback: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(callback);
      return () => listeners.get(event)?.delete(callback);
    },
  });
  const setFocused = (value: boolean) =>
    act(async () => {
      focused = value;
      listeners.get(value ? "focus" : "blur")?.forEach((listener) => listener());
    });
  const view = await renderScreen(ProfileHomeScreen as never, { name: "ProfileHome", navigation });
  assert.match(view.text(), /@old_name/);
  await setFocused(false);
  handle = "new_name";
  await setFocused(true);
  await view.settle();
  assert.match(view.text(), /@new_name/);
});
