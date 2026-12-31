import { useEffect, useState } from "react";
import { AppState } from "react-native";
import {
  isDefaultLocation,
  LOCATION_REFRESH_MAX_AGE_MS,
  useLocationStore,
} from "@/store/useLocationStore";

// Keep Home's clock current across midnight, foregrounding and location expiry.
// refreshLocation never prompts and never replaces a manual selection.
export function useTopPickLocation(focused: boolean) {
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  const [now, setNow] = useState(Date.now);
  const point = useLocationStore((s) => s.currentLocation);
  const live = useLocationStore(
    (s) =>
      s.permission === "granted" &&
      s.gpsBadgeState === "live" &&
      !s.manualLocation &&
      !s.manualCoordinate &&
      !s.manualPlaceName,
  );
  const fix = useLocationStore((s) => s.lastLocationFixAt);
  useEffect(() => {
    if (!focused) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const untilExpiry = (fix ?? 0) + LOCATION_REFRESH_MAX_AGE_MS - time;
      if (live && fix != null && untilExpiry <= 0)
        void useLocationStore.getState().refreshLocation();
      timer = setTimeout(
        tick,
        Math.min(60_000 - (time % 60_000), untilExpiry > 0 ? untilExpiry : Infinity),
      );
    };
    const subscription = AppState.addEventListener("change", (state) => {
      setForeground(state === "active");
      if (state === "active") tick();
      else clearTimeout(timer);
    });
    tick();
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [fix, focused, live]);
  const age = now - (fix ?? 0);
  const gps =
    focused &&
    foreground &&
    live &&
    age >= 0 &&
    age < LOCATION_REFRESH_MAX_AGE_MS &&
    !isDefaultLocation(point)
      ? point
      : undefined;
  return { now, gps };
}
