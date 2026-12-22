import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import type * as AnimationModule from "react-native-reanimated";

import { cleanup, render } from "@/test/render";
import { ImportSharePromptSheet } from "./ImportSharePrompt";
import type { SocialImportRecord } from "./types";

afterEach(cleanup);

const items: SocialImportRecord[] = [
  {
    id: "local-1",
    localId: "local-1",
    sourceUrl: "https://www.instagram.com/reel/example/",
    note: null,
    createdAt: "2026-11-26T00:00:00.000Z",
    revision: 0,
    venueId: null,
    dishId: null,
    venueName: null,
    dishName: null,
    pending: true,
  },
  {
    id: "server-2",
    localId: "local-2",
    sourceUrl: "https://example.org/food",
    note: null,
    createdAt: "2026-11-26T00:00:00.000Z",
    revision: 1,
    venueId: null,
    dishId: null,
    venueName: null,
    dishName: null,
    pending: false,
  },
  {
    id: "server-3",
    localId: "local-3",
    sourceUrl: "https://www.youtube.com/shorts/example",
    note: null,
    createdAt: "2026-11-26T00:00:00.000Z",
    revision: 2,
    venueId: "stall-1",
    dishId: "dish-1",
    venueName: "Market Stall",
    dishName: "Fish Soup",
    pending: false,
  },
];

const noop = () => {};
const operations = {
  enabled: true,
  promptRecords: items,
  unclaimedCount: 0,
  claim: async () => {},
  dismissClaim: async () => {},
  dismissPrompt: async () => {},
  onReview: noop,
  onOpenStall: noop,
  onOpenDish: noop,
};

test("shows one private batch with offline, unlinked, and confirmed rows", async () => {
  const view = await render(<ImportSharePromptSheet {...operations} />);
  assert.ok(view.findByText("Saved from sharing"));
  assert.ok(view.findByText("instagram.com"));
  assert.ok(view.findByText("Saved on this device"));
  assert.ok(view.findByLabel("Review saved post"));
  assert.ok(view.findByLabel("Find a place"));
  assert.ok(view.findByLabel("Market Stall"));
  assert.ok(view.findByLabel("Fish Soup"));
});

test("asks for explicit account claim without revealing source details", async () => {
  let claimed = 0;
  const view = await render(
    <ImportSharePromptSheet
      {...operations}
      unclaimedCount={1}
      claim={async () => {
        claimed += 1;
      }}
    />,
  );
  assert.ok(view.findByText("Save shared posts?"));
  assert.equal(view.findByText("instagram.com"), null);
  assert.equal(view.findByText("Fish Soup"), null);
  await view.press(view.findByLabel("Save to this account"));
  assert.equal(claimed, 1);
});

test("acknowledges the batch before routing to the selected dish", async () => {
  // The harness normally skips animation completion callbacks.
  const animation = require("react-native-reanimated") as typeof AnimationModule;
  const original = animation.withTiming;
  const events: string[] = [];
  animation.withTiming = ((value, _config, callback) => {
    if (callback) queueMicrotask(() => callback(true, value));
    return value;
  }) as typeof animation.withTiming;
  try {
    const view = await render(
      <ImportSharePromptSheet
        {...operations}
        dismissPrompt={async () => {
          events.push("dismiss");
        }}
        onOpenDish={(dishId) => events.push(dishId)}
      />,
    );
    await view.press(view.findByLabel("Fish Soup"));
    await view.settle();
    assert.deepEqual(events, ["dismiss", "dish-1"]);
  } finally {
    animation.withTiming = original;
  }
});
