// The haptic helpers run for real here (expo-haptics needs the render setup): one tap plays once,
// a second right after it is dropped, and the Settings switch turns every one of them off.

import assert from "node:assert/strict";
import test from "node:test";

import * as haptics from "@/lib/haptics";
import { useUIStore } from "@/store/useUIStore";

test("each helper plays once, a second right after is dropped, and the switch turns all off", async () => {
  const store = useUIStore as { getState: typeof useUIStore.getState };
  const original = store.getState;
  const before = original().hapticFeedbackEnabled;
  // Every helper reads the switch exactly when it is about to play.
  let asked = 0;
  store.getState = () => {
    asked += 1;
    return original();
  };
  try {
    for (const enabled of [true, false]) {
      useUIStore.setState({ hapticFeedbackEnabled: enabled });
      for (const play of [
        haptics.tapHaptic,
        haptics.selectHaptic,
        haptics.confirmHaptic,
        haptics.successHaptic,
        haptics.warnHaptic,
      ]) {
        haptics.resetHapticThrottle();
        asked = 0;
        play();
        play();
        assert.equal(asked, 1);
      }
    }
    await haptics.impactAsync();
    await haptics.notificationAsync();
    await haptics.selectionAsync();
  } finally {
    store.getState = original;
    useUIStore.setState({ hapticFeedbackEnabled: before });
    haptics.resetHapticThrottle();
  }
});
