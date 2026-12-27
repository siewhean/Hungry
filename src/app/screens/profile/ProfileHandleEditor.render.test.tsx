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
