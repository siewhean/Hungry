import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import React, { act } from "react";
import { View } from "react-native";

import { cleanup, render } from "@/test/render";
import { AppText } from "@/components/ui";
import { SearchResultRow, SearchResultRowSkeleton } from "./SearchResultRow";

afterEach(() => cleanup());

const base = {
  title: "Laksa",
  stallName: "Katong Kitchen",
  place: "Maxwell Food Centre",
  accessibilityLabel: "Laksa from Katong Kitchen",
};

test("a dish without a photo or a rating shows the stall's initials and no star", async () => {
  let opened = 0;
  const view = await render(<SearchResultRow {...base} onPress={() => (opened += 1)} />);
  assert.match(view.text(), /KK/, "the stall's initials stand in for the photo");
  assert.match(view.text(), /Laksa.*Katong Kitchen.*Maxwell Food Centre/s);
  assert.doesNotMatch(view.text(), /Verified|·/);
  assert.equal(view.container.querySelector("img"), null);
  await view.press(view.findByLabel("Laksa from Katong Kitchen"));
  assert.equal(opened, 1);
});

test("a full row shows the price, rating, distance and verified label", async () => {
  const view = await render(
    <SearchResultRow
      {...base}
      distance="350 m"
      rating="4.8 (118)"
      price={<AppText>S$6.50</AppText>}
      verified
      onPress={() => {}}
    />,
  );
  assert.match(view.text(), /350 m/);
  assert.match(view.text(), /S\$6\.50/);
  assert.match(view.text(), /4\.8 \(118\)/);
  assert.match(view.text(), /Verified/);
});

test("the action sits beside the row's button and does not open the row", async () => {
  const view = await render(
    <SearchResultRow {...base} onPress={() => {}} testID="row" action={<View testID="heart" />} />,
  );
  const row = view.findByTestId("row");
  const heart = view.findByTestId("heart");
  assert.ok(row && heart);
  assert.equal(row.contains(heart), false);
});

test("the loading row has no text to read out", async () => {
  const view = await render(<SearchResultRowSkeleton />);
  assert.equal(view.text().trim(), "");
});

test("a photo leads the row, and one that fails to load gives way to the stall's initials", async () => {
  const uri = "https://example.com/laksa.jpg";
  const view = await render(<SearchResultRow {...base} imageUrl={uri} onPress={() => {}} />);
  const photo = () =>
    view.container.querySelector<HTMLElement & { __triggerError?: () => void }>(
      `[data-uri="${uri}"]`,
    );
  assert.ok(photo());
  assert.doesNotMatch(view.text(), /KK/);
  await act(async () => photo()?.__triggerError?.());
  assert.equal(photo(), null);
  assert.match(view.text(), /KK/);
  assert.match(view.text(), /Laksa.*Katong Kitchen/s);
});

test('layout="list" always renders the compact horizontal row with logo/initials even when imageUrl is provided', async () => {
  const uri = "https://example.com/stall-banner.jpg";
  const view = await render(
    <SearchResultRow {...base} imageUrl={uri} layout="list" onPress={() => {}} />,
  );
  assert.equal(
    view.container.querySelector(`[data-uri="${uri}"]`),
    null,
    "list layout skips the full-width photo banner",
  );
  assert.match(view.text(), /KK/, "shows the initials tile in the compact row");
});
