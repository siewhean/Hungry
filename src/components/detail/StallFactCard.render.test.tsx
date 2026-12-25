import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import React from "react";

import { cleanup, render } from "@/test/render";
import { StallFactCard } from "./StallFactCard";

afterEach(() => cleanup());

const WEEK = [
  { label: "Monday", text: "10am to 8pm" },
  { label: "Tuesday", text: "Closed" },
];
const hours = {
  hoursLabel: "Open now",
  isOpen: true,
  today: WEEK.slice(0, 1),
  week: WEEK,
  expandable: true,
};

test("no ratings: only the hours show", async () => {
  const view = await render(<StallFactCard {...hours} rating={undefined} />);
  assert.doesNotMatch(view.text(), /rating/);
  assert.match(view.text(), /Open now.*Monday: 10am to 8pm/s);
});

test("one or two ratings are counted, never averaged", async () => {
  for (const [reviewCount, label] of [
    [1, "1 dish rating so far"],
    [2, "2 dish ratings so far"],
  ] as const) {
    const view = await render(<StallFactCard {...hours} rating={{ rating: 5, reviewCount }} />);
    assert.ok(view.findByLabel(label));
    assert.doesNotMatch(view.text(), /5\.0/);
    await cleanup();
  }
});

test("three ratings show the average, and a tap goes to the reviews", async () => {
  let taps = 0;
  const view = await render(
    <StallFactCard
      {...hours}
      rating={{ rating: 4.64, reviewCount: 3 }}
      onPressRating={() => (taps += 1)}
    />,
  );
  assert.match(view.text(), /4\.6/);
  await view.press(view.findByLabel("Rated 4.6 out of 5 from 3 dish ratings"));
  assert.equal(taps, 1);
});

test("the week opens inside the card and closes again", async () => {
  const view = await render(<StallFactCard {...hours} />);
  assert.equal(view.findByLabel("Tuesday, Closed"), null);
  await view.press(view.findByLabel("Opening hours, Open now"));
  assert.ok(view.findByLabel("Monday, 10am to 8pm"));
  assert.ok(view.findByLabel("Tuesday, Closed"));
  await view.press(view.findByLabel("Opening hours, Open now"));
  assert.equal(view.findByLabel("Tuesday, Closed"), null);
});

test("hours with nothing more to show are not a button", async () => {
  const view = await render(
    <StallFactCard
      hoursLabel="Hours not confirmed"
      isOpen={false}
      today={[]}
      week={[]}
      expandable={false}
    />,
  );
  const row = view.findByLabel("Opening hours, Hours not confirmed");
  assert.ok(row);
  assert.notEqual(row.getAttribute("role"), "button");
});
