import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";

import { cleanup, render } from "@/test/render";
import { StallAboutCard } from "./StallAboutCard";

afterEach(() => cleanup());

test("rows show what they open and do it on a tap", async () => {
  const opened: string[] = [];
  const view = await render(
    <StallAboutCard
      description="Family recipe since 1988."
      rows={[
        {
          id: "call",
          label: "Call",
          value: "6123 4567",
          icon: null,
          accessibilityLabel: "Call Tian Tian on 6123 4567",
          onPress: () => opened.push("call"),
        },
      ]}
    />,
  );
  assert.match(view.text(), /About.*Family recipe since 1988\..*Call.*6123 4567/s);
  await view.press(view.findByLabel("Call Tian Tian on 6123 4567"));
  assert.deepEqual(opened, ["call"]);
});

test("nothing known: no empty About section", async () => {
  const view = await render(<StallAboutCard rows={[]} />);
  assert.equal(view.findByTestId("stall-about"), null);
});
