import assert from "node:assert/strict";
import { createElement } from "react";
import test, { afterEach } from "node:test";

import { FreshHomeReviews } from "./HomeLaunchSections";
import { cleanup, render } from "@/test/render";

afterEach(cleanup);

test("when there are no nearby review rows, Home links to the full review feed", async () => {
  let didOpenReviews = false;
  const view = await render(createElement(FreshHomeReviews, {
    enabled: true,
    dishes: [],
    reloadKey: 0,
    onSeeAll: () => { didOpenReviews = true; },
    onOpenDish: () => assert.fail("A missing review cannot open a dish"),
  }));
  await view.press(view.findByLabel("Fresh reviews near you. Browse reviews."));
  assert.ok(didOpenReviews);
});
