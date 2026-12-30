import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";

import { useUIStore } from "@/store/useUIStore";

// One shared read of the system Reduce Motion setting for every image, so a long list does not
// ask the system once per photo.
let systemReduceMotion = false;
const reduceMotionListeners = new Set<() => void>();
let reduceMotionWatching = false;
function watchSystemReduceMotion() {
  if (reduceMotionWatching) return;
  reduceMotionWatching = true;
  const update = (enabled: boolean) => {
    if (enabled === systemReduceMotion) return;
    systemReduceMotion = enabled;
    reduceMotionListeners.forEach((listener) => listener());
  };
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then(update)
    .catch(() => undefined);
  AccessibilityInfo.addEventListener?.("reduceMotionChanged", update);
}
function subscribeReduceMotion(listener: () => void) {
  watchSystemReduceMotion();
  reduceMotionListeners.add(listener);
  return () => {
    reduceMotionListeners.delete(listener);
  };
}
const getSystemReduceMotion = () => systemReduceMotion;

/** Images appear without a fade when the diner asked for less motion, in Hungry or in the system. */
export function useImageFadeOff(): boolean {
  const appReduced = useUIStore((state) => state.reducedMotionEnabled);
  const systemReduced = useSyncExternalStore(
    subscribeReduceMotion,
    getSystemReduceMotion,
    getSystemReduceMotion,
  );
  return Boolean(appReduced || systemReduced);
}
