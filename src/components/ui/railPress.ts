import { createContext, useContext, useRef } from "react";
import type { GestureResponderEvent, PressableProps } from "react-native";

export const RailTouchContext = createContext(false);

const TAP_SLOP = 10;

type PressHandlers = Pick<
  PressableProps,
  "onPress" | "onLongPress" | "onTouchStart" | "onTouchMove" | "onTouchCancel"
>;

type Touch = { identifier: string; x: number; y: number; moved: boolean };

function hasMoved(touch: Touch, { nativeEvent }: GestureResponderEvent) {
  return (
    Math.abs(nativeEvent.pageX - touch.x) > TAP_SLOP ||
    Math.abs(nativeEvent.pageY - touch.y) > TAP_SLOP
  );
}

/** Reject a drag even if its finger remained inside a large card's press bounds. */
export function useRailPress(handlers: PressHandlers): PressHandlers {
  const inHorizontalRail = useContext(RailTouchContext);
  const touch = useRef<Touch | undefined>(undefined);
  if (!inHorizontalRail) return handlers;

  const canActivate = (event: GestureResponderEvent) => {
    const current = touch.current;
    // Keyboard and accessibility activation do not report a touch identifier.
    return (
      !current ||
      event.nativeEvent.identifier !== current.identifier ||
      (!current.moved && !hasMoved(current, event))
    );
  };

  return {
    onTouchStart(event) {
      const { identifier, pageX, pageY, touches } = event.nativeEvent;
      if (touches?.length > 1 && touch.current) {
        touch.current.moved = true;
      } else {
        touch.current = { identifier, x: pageX, y: pageY, moved: false };
      }
      handlers.onTouchStart?.(event);
    },
    onTouchMove(event) {
      const current = touch.current;
      if (
        current &&
        current.identifier === event.nativeEvent.identifier &&
        hasMoved(current, event)
      ) {
        current.moved = true;
      }
      handlers.onTouchMove?.(event);
    },
    onTouchCancel(event) {
      if (touch.current) touch.current.moved = true;
      handlers.onTouchCancel?.(event);
    },
    onPress: handlers.onPress
      ? (event) => {
          if (canActivate(event)) handlers.onPress?.(event);
        }
      : undefined,
    onLongPress: handlers.onLongPress
      ? (event) => {
          if (canActivate(event)) handlers.onLongPress?.(event);
        }
      : undefined,
  };
}
