import { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";

const MINUTE_MS = 60_000;

/**
 * The current time, refreshed when the screen gets focus and at each new minute while it has it,
 * so "Open now" does not stay on a page after the stall has closed.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setTimeout>;
      const tick = () => {
        const time = Date.now();
        setNow(new Date(time));
        timer = setTimeout(tick, MINUTE_MS - (time % MINUTE_MS));
      };
      tick();
      return () => clearTimeout(timer);
    }, []),
  );
  return now;
}
