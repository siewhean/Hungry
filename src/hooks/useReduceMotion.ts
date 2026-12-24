import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { useUIStore } from "@/store/useUIStore";

export function useReduceMotion() {
  const appReducedMotion = useUIStore((state) => state.reducedMotionEnabled);
  // Seed the first frame synchronously, then follow live accessibility changes.
  const initialMotion = useReducedMotion();
  const [systemReducedMotion, setSystemReducedMotion] = useState(initialMotion);

  useEffect(() => {
    let acceptInitialRead = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (acceptInitialRead) {
          setSystemReducedMotion(enabled);
        }
      })
      .catch(() => undefined);

    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      acceptInitialRead = false;
      setSystemReducedMotion(Boolean(enabled));
    });

    return () => {
      acceptInitialRead = false;
      subscription.remove();
    };
  }, []);

  return appReducedMotion || systemReducedMotion;
}
