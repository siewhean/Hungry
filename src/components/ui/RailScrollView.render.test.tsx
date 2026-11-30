// Home's sideways scroller. Run with
// `HUNGRY_DATA_SOURCE=mock node scripts/test-render.mjs src/components/ui/RailScrollView.render.test.tsx`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { afterEach } from "node:test";
import { type GestureResponderEvent, Text } from "react-native";

import { cleanup, render } from "@/test/render";

import { RailScrollView } from "./RailScrollView";
import { useRailPress } from "./railPress";

afterEach(cleanup);

test("RailScrollView shows its children in a sideways scroller", async () => {
  const view = await render(
    <RailScrollView horizontal testID="rail">
      <Text>First card</Text>
      <Text>Second card</Text>
    </RailScrollView>,
  );
  assert.ok(view.findByTestId("rail"), "the scroller renders");
  assert.match(view.text(), /First card/);
  assert.match(view.text(), /Second card/);
});

test("on a phone it is gesture-handler's ScrollView, so two rows can be swiped at once", () => {
  const source = readFileSync("src/components/ui/RailScrollView.tsx", "utf8");
  assert.match(source, /Platform\.OS === "web" \? NativeScrollView : GestureScrollView/);
  // Home's rows, the Home chips and the dish rails all use it rather than the plain ScrollView.
  const home = readFileSync("src/app/screens/discover/DiscoverHomeScreen.tsx", "utf8");
  assert.doesNotMatch(home, /<ScrollView\s+horizontal/);
  const chips = readFileSync("src/components/ui/FilterChipRail.tsx", "utf8");
  assert.match(chips, /<RailScrollView/);
  const rail = readFileSync("src/components/discover/home/DiscoverBiteRail.tsx", "utf8");
  assert.doesNotMatch(rail, /<ScrollView\s+horizontal/);
});

test("RailScrollView lets native scrolling consume a touch during momentum", () => {
  const source = readFileSync("src/components/ui/RailScrollView.tsx", "utf8");
  assert.doesNotMatch(source, /allowTapsWhileScrolling/);
  const patch = readFileSync("patches/react-native+0.86.3.patch", "utf8");
  assert.match(patch, /this\._isAnimating\(\) && this\.props\.allowTapsWhileScrolling !== true/);
});

function touch(x: number, y: number) {
  return { nativeEvent: { identifier: "1", pageX: x, pageY: y } } as GestureResponderEvent;
}

test("a horizontal rail rejects drags and cancellations but keeps deliberate taps and accessible activation", async () => {
  let opened = 0;
  let held = 0;
  let handlers: ReturnType<typeof useRailPress> = {};
  function Card() {
    handlers = useRailPress({
      onPress: () => opened++,
      onLongPress: () => held++,
    });
    return <Text>Card</Text>;
  }
  await render(
    <RailScrollView horizontal>
      <Card />
    </RailScrollView>,
  );

  handlers.onTouchStart?.(touch(20, 200));
  handlers.onPress?.(touch(20, 175));
  assert.equal(opened, 0, "a vertical swipe release cannot open the card");

  handlers.onTouchStart?.(touch(20, 200));
  handlers.onTouchMove?.(touch(47, 200));
  handlers.onLongPress?.(touch(47, 200));
  handlers.onPress?.(touch(21, 200));
  assert.equal(opened, 0, "dragging back over the start does not turn a swipe into a tap");
  assert.equal(held, 0, "a horizontal drag cannot open the hold menu");

  handlers.onTouchStart?.(touch(20, 200));
  handlers.onTouchCancel?.(touch(20, 200));
  handlers.onPress?.(touch(20, 200));
  assert.equal(opened, 0, "a canceled touch cannot open the card");

  handlers.onTouchStart?.(touch(20, 200));
  handlers.onPress?.(touch(23, 197));
  assert.equal(opened, 1, "a deliberately placed tap can open the card");

  handlers.onTouchMove?.(touch(40, 200));
  handlers.onPress?.({ nativeEvent: {} } as GestureResponderEvent);
  assert.equal(opened, 2, "activation without a touch bypasses the drag gate");
});
