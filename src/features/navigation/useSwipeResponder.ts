import { useMemo, useRef } from "react";
import { PanResponder, useWindowDimensions, type GestureResponderEvent } from "react-native";

import {
  EDGE_SWIPE_ZONE,
  classifySwipe,
  type SwipeIntent,
} from "@/features/navigation/swipeIntent";

/** Sideways travel (pt) before the swipe takes over the touch. */
export const SWIPE_ACTIVATE_DISTANCE = 12;
/** The sideways move must beat the up/down move by this much, so a scroll never turns into a swipe. */
const ACTIVATE_RATIO = 1.5;

/**
 * "edge": only a swipe that starts in the thin band down a screen edge counts, and it takes the
 * touch before anything underneath. "content": only a swipe that starts elsewhere counts, and
 * whatever sits underneath (a button, a scroll view) gets the first chance at the touch.
 */
export type SwipeMode = "edge" | "content";

export type SwipeResponderOptions = {
  captureContent?: boolean;
  allowLeftEdge?: boolean;
  allowRightEdge?: boolean;
  shouldIgnoreCapture?: () => boolean;
  onTouchBeginCapture?: () => void;
};

/**
 * Sideways swipes through React Native's own touch system, not the gesture handler: no native
 * recognizer sits over the page, so the system's back swipe from the left edge of a pushed
 * screen is left alone, and the swipe works the same on every screen it is used on.
 */
export function useSwipeResponder(
  mode: SwipeMode,
  onIntent: (intent: SwipeIntent) => void,
  options?: SwipeResponderOptions,
) {
  const { width } = useWindowDimensions();
  const latest = useRef({ width, onIntent, options });
  latest.current = { width, onIntent, options };
  const track = useRef({ startX: 0, startY: 0, x: 0, y: 0, t: 0, prevX: 0, prevT: 0 });
  const captureContent = Boolean(options?.captureContent);

  return useMemo(() => {
    const sample = (event: GestureResponderEvent) => {
      const { pageX, pageY, timestamp } = event.nativeEvent;
      const t = track.current;
      t.prevX = t.x;
      t.prevT = t.t;
      t.x = pageX;
      t.y = pageY;
      t.t = timestamp;
    };
    const shouldTake = (event: GestureResponderEvent) => {
      sample(event);
      const t = track.current;
      const { width: screenWidth, options: currentOptions } = latest.current;
      if (mode === "content") {
        if (currentOptions?.shouldIgnoreCapture?.()) return false;
        const inLeftEdge = !currentOptions?.allowLeftEdge && t.startX <= EDGE_SWIPE_ZONE;
        const inRightEdge =
          !currentOptions?.allowRightEdge && t.startX >= screenWidth - EDGE_SWIPE_ZONE;
        if (inLeftEdge || inRightEdge) return false;
      } else {
        const inEdgeBand = t.startX <= EDGE_SWIPE_ZONE || t.startX >= screenWidth - EDGE_SWIPE_ZONE;
        if (!inEdgeBand) return false;
      }
      const dx = Math.abs(t.x - t.startX);
      const dy = Math.abs(t.y - t.startY);
      return dx > SWIPE_ACTIVATE_DISTANCE && dx > dy * ACTIVATE_RATIO;
    };
    const moveHandlers =
      mode === "edge"
        ? { onMoveShouldSetPanResponderCapture: shouldTake }
        : captureContent
          ? {
              onMoveShouldSetPanResponderCapture: shouldTake,
              onMoveShouldSetPanResponder: shouldTake,
            }
          : { onMoveShouldSetPanResponder: shouldTake };

    return PanResponder.create({
      // Notes where the touch began; never claims it.
      onStartShouldSetPanResponderCapture: (event) => {
        latest.current.options?.onTouchBeginCapture?.();
        const { pageX, pageY, timestamp } = event.nativeEvent;
        track.current = {
          startX: pageX,
          startY: pageY,
          x: pageX,
          y: pageY,
          t: timestamp,
          prevX: pageX,
          prevT: timestamp,
        };
        return false;
      },
      ...moveHandlers,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: sample,
      onPanResponderRelease: (event) => {
        sample(event);
        const t = track.current;
        const elapsed = t.t - t.prevT;
        const rawIntent = classifySwipe({
          startX: t.startX,
          translationX: t.x - t.startX,
          translationY: t.y - t.startY,
          velocityX: elapsed > 0 ? ((t.x - t.prevX) / elapsed) * 1000 : 0,
          screenWidth: latest.current.width,
        });
        if (!rawIntent) return;
        const currentOptions = latest.current.options;
        const intent: SwipeIntent =
          mode === "content" && rawIntent === "edge-from-left" && currentOptions?.allowLeftEdge
            ? "content-right"
            : mode === "content" &&
                rawIntent === "edge-from-right" &&
                currentOptions?.allowRightEdge
              ? "content-left"
              : rawIntent;
        latest.current.onIntent(intent);
      },
    });
  }, [captureContent, mode]).panHandlers;
}
