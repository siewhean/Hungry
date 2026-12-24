import assert from "node:assert/strict";
import test, { afterEach } from "node:test";

import { PanResponder, Text, type PanResponderGestureState } from "react-native";

import { cleanup, render } from "@/test/render";

import { NativeTabSwipeScene, type NativeTabSwipeHandoff } from "./NativeTabSwipeScene";

afterEach(cleanup);

const order = ["Discover", "Reviews", "Saved", "Profile"];

function gesture(overrides: Partial<PanResponderGestureState> = {}): PanResponderGestureState {
  return {
    stateID: 1,
    _accountsForMovesUpTo: 0,
    numberActiveTouches: 1,
    x0: 380,
    y0: 240,
    moveX: 198,
    moveY: 240,
    dx: -182,
    dy: 0,
    vx: -0.2,
    vy: 0,
    ...overrides,
  };
}

test("the native edge gesture commits once, rejects vertical and central swipes, and can cancel", async (t) => {
  const create = t.mock.method(PanResponder, "create", () => ({ panHandlers: {} }));
  const changes: string[] = [];
  const handoff: { current: NativeTabSwipeHandoff } = { current: null };

  const view = await render(
    <NativeTabSwipeScene
      tabKey="Reviews"
      order={order}
      jumpTo={(key) => changes.push(key)}
      handoff={handoff}
      reduceMotion
      backgroundColor="#fff"
    >
      <Text>Review feed</Text>
    </NativeTabSwipeScene>,
  );
  assert.match(view.text(), /Review feed/);

  const config = create.mock.calls[0].arguments[0];
  assert.ok(config);
  const touch = {} as Parameters<NonNullable<typeof config.onPanResponderGrant>>[0];

  assert.equal(config.onMoveShouldSetPanResponderCapture?.(touch, gesture({ x0: 180 })), false);
  assert.equal(
    config.onMoveShouldSetPanResponderCapture?.(touch, gesture({ dx: -20, dy: 170 })),
    false,
  );

  const drag = gesture();
  assert.equal(config.onMoveShouldSetPanResponderCapture?.(touch, drag), true);
  config.onPanResponderGrant?.(touch, drag);
  config.onPanResponderTerminate?.(touch, drag);
  config.onPanResponderRelease?.(touch, drag);
  assert.deepEqual(changes, []);

  config.onPanResponderGrant?.(touch, drag);
  config.onPanResponderRelease?.(touch, drag);
  config.onPanResponderRelease?.(touch, drag);
  assert.deepEqual(changes, ["Saved"]);
  assert.equal(handoff.current, null, "Reduce Motion changes tabs without an incoming slide");
});
