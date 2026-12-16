import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/**
 * Tracks the system "Reduce Transparency" accessibility setting so Liquid Glass
 * surfaces automatically fall back to high-contrast opaque fills when enabled.
 */
export function useReduceTransparency(): boolean {
  const [reducedTransparency, setReducedTransparency] = useState(false);

  useEffect(() => {
    let active = true;

    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((enabled) => {
        if (active) {
          setReducedTransparency(Boolean(enabled));
        }
      })
      .catch(() => undefined);

    const subscription = AccessibilityInfo.addEventListener?.(
      "reduceTransparencyChanged",
      (enabled) => {
        setReducedTransparency(Boolean(enabled));
      },
    );

    return () => {
      active = false;
      subscription?.remove?.();
    };
  }, []);

  return reducedTransparency;
}
