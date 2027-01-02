import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import * as haptics from "@/lib/haptics";
import { useUIStore } from "@/store/useUIStore";
import { playedHaptics } from "@/test/expoHapticsStub";

const source = readFileSync(new URL("./haptics.ts", import.meta.url), "utf8");

test("every haptic goes through the Settings switch", () => {
  assert.match(source, /if \(!isHapticFeedbackEnabled\(\)\) return;/);
  assert.equal((source.match(/from "expo-haptics"/g) ?? []).length, 1);
});

test("the semantic helpers are gentle: light, soft or selection, with success only for milestones", () => {
  for (const name of [
    "tapHaptic",
    "selectHaptic",
    "confirmHaptic",
    "successHaptic",
    "warnHaptic",
    "errorHaptic",
  ]) {
    assert.match(source, new RegExp(`export function ${name}\\(`));
  }
  assert.match(source, /tapHaptic[\s\S]*ImpactFeedbackStyle\.Light/);
  assert.match(source, /confirmHaptic[\s\S]*ImpactFeedbackStyle\.Soft/);
  assert.doesNotMatch(
    source.split("// Semantic helpers")[1] ?? "",
    /ImpactFeedbackStyle\.(Heavy|Rigid|Medium)/,
  );
});

test("rapid taps are throttled so haptics never stack", () => {
  assert.match(source, /const MIN_GAP_MS = 80;/);
  assert.match(source, /if \(now - lastHapticAt < MIN_GAP_MS\) return false;/);
});

test("one tap plays once, a second right after is dropped, and the switch turns all off", async () => {
  const before = useUIStore.getState().hapticFeedbackEnabled;
  const helpers = [
    haptics.tapHaptic,
    haptics.selectHaptic,
    haptics.confirmHaptic,
    haptics.successHaptic,
    haptics.warnHaptic,
    haptics.errorHaptic,
  ];
  const playEachTwice = () => {
    playedHaptics.length = 0;
    for (const play of helpers) {
      haptics.resetHapticThrottle();
      play();
      play();
    }
    return [...playedHaptics];
  };
  try {
    useUIStore.setState({ hapticFeedbackEnabled: true });
    assert.deepEqual(playEachTwice(), [
      "impact:light",
      "selection",
      "impact:soft",
      "notification:success",
      "notification:warning",
      "notification:error",
    ]);
    useUIStore.setState({ hapticFeedbackEnabled: false });
    assert.deepEqual(playEachTwice(), []);
  } finally {
    useUIStore.setState({ hapticFeedbackEnabled: before });
    haptics.resetHapticThrottle();
  }
});
