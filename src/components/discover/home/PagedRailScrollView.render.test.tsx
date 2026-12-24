import assert from "node:assert/strict";
import { createElement } from "react";
import { Text } from "react-native";
import test, { afterEach } from "node:test";

import { cleanup, render } from "@/test/render";
import { PagedRailScrollView } from "@/components/discover/home/PagedRailScrollView";

afterEach(cleanup);

test("PagedRailScrollView renders strictly unique items for a 3-item rail even when infiniteLoop is passed", async () => {
  const items = [
    { id: "stall-1", name: "Stall 1" },
    { id: "stall-2", name: "Stall 2" },
    { id: "stall-3", name: "Stall 3" },
  ];

  const view = await render(
    createElement(PagedRailScrollView<(typeof items)[number]>, {
      items,
      initialCount: 10,
      infiniteLoop: true,
      hasMore: false,
      getItemKey: (item) => item.id,
      renderItem: (item) =>
        createElement(Text, { key: item.id, testID: `card-${item.id}` }, item.name),
    }),
  );

  assert.equal(view.container.querySelectorAll('[data-testid^="card-"]').length, 3);
  assert.ok(view.findByText("Stall 1"));
  assert.ok(view.findByText("Stall 2"));
  assert.ok(view.findByText("Stall 3"));
});

test("PagedRailScrollView deduplicates duplicate keys passed in items", async () => {
  const items = [
    { id: "d1", name: "Laksa" },
    { id: "d1", name: "Laksa Duplicate" },
    { id: "d2", name: "Chicken Rice" },
  ];

  const view = await render(
    createElement(PagedRailScrollView<(typeof items)[number]>, {
      items,
      initialCount: 8,
      getItemKey: (item) => item.id,
      renderItem: (item) =>
        createElement(Text, { key: item.id, testID: `item-${item.id}` }, item.name),
    }),
  );

  assert.equal(view.container.querySelectorAll('[data-testid^="item-"]').length, 2);
  assert.equal(view.findByText("Laksa Duplicate"), null);
});
