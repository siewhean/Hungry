// Initials shown when a person has no photo. Run with
// `node scripts/test-render.mjs src/components/ui/Avatar.render.test.tsx`.

import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { createElement } from "react";

import { EditProfileScreen } from "@/app/screens/profile/EditProfileScreen";
import { Avatar, avatarInitials } from "@/components/ui/Avatar";
import { useProfileStore } from "@/store/useProfileStore";
import { cleanup, render, renderScreen } from "@/test/render";
import { enterScenario } from "@/test/render/sessions";

beforeEach(() => enterScenario("user"));
afterEach(cleanup);

test("initials are whole characters, so an emoji is never cut in half", () => {
  assert.equal(avatarInitials("Sarah Lim"), "SL");
  assert.equal(avatarInitials("🍜 Mei"), "🍜M");
  assert.equal(avatarInitials("\u200bMei Tan"), "MT");
  assert.equal(avatarInitials("\u200b \u3164"), "HU");
});

test("an emoji name shows whole on the avatar and on Edit profile", async () => {
  const avatar = await render(createElement(Avatar, { name: "🍜 Mei" }));
  assert.ok(avatar.findByText("🍜M"));
  await avatar.unmount();

  useProfileStore.setState((state) => ({
    profile: { ...state.profile, displayName: "🍜 Mei", avatarUrl: undefined },
  }));
  const edit = await renderScreen(EditProfileScreen as never, { name: "EditProfile" });
  assert.ok(edit.findByText("🍜M"));
});
