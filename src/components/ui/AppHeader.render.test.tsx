// The shared page header: its title is a heading and its back button is the round one.
// Run with `node scripts/test-render.mjs src/components/ui/AppHeader.render.test.tsx`.
import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { AppHeader } from "@/components/ui";

afterEach(cleanup);

test("the title is a heading, and leaving says and does what the page asks", async () => {
  let left = 0;
  const view = await render(
    createElement(AppHeader, {
      title: "Edit profile",
      backLabel: "Cancel",
      onBackPress: () => {
        left += 1;
      },
    }),
  );
  assert.equal(document.body.querySelector("h1,h2,h3,[role=heading]")?.textContent, "Edit profile");
  await view.press(view.findByLabel("Cancel"));
  assert.equal(left, 1);
});

test("a page that hides back shows no back button", async () => {
  const view = await render(createElement(AppHeader, { title: "Reviews", showBack: false }));
  assert.equal(view.findByLabel("Go back"), null);
});
