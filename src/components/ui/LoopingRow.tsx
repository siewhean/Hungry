import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { NavigationContext } from "@react-navigation/native";
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  Easing,
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDecay,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { RailScrollView } from "./RailScrollView";

/** Points the row moves each second. */
const LOOP_SPEED = 28;

function useOptionalIsFocused(): boolean {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => (nav ? nav.isFocused() : true));
  useEffect(() => {
    if (!nav) return undefined;
    setFocused(nav.isFocused());
    const unsubFocus = nav.addListener("focus", () => setFocused(true));
    const unsubBlur = nav.addListener("blur", () => setFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [nav]);
  return focused;
}

/**
 * A row of chips that drifts sideways by itself and responds 1:1 to horizontal swipes with
 * Apple-style momentum decay and seamless wrap-around, with enough copies to cover the viewport
 * throughout a full cycle. Chips that all fit on the screen stay still and show once, so one
 * recent search is never listed five times. With reduced motion it is a plain scrolling row.
 */
export function LoopingRow({
  children,
  gap,
  direction = "left",
  horizontalPadding = 0,
  reduceMotion = false,
  style,
  testID,
}: {
  children: ReactNode;
  gap: number;
  direction?: "left" | "right";
  horizontalPadding?: number;
  reduceMotion?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);
  const [isInteracting, setIsInteracting] = useState(false);
  const isFocused = useOptionalIsFocused();

  const initialDir = direction === "right" ? 1 : -1;
  const rawOffset = useSharedValue(0);
  const dragStart = useSharedValue(0);
  const driftDir = useSharedValue(initialDir);
  const cycleWidthSv = useSharedValue(0);
  const shouldLoopSv = useSharedValue(false);
  const viewportWidthSv = useSharedValue(0);

  const overflows = viewportWidth > 0 && contentWidth + horizontalPadding * 2 > viewportWidth;
  const shouldLoop = overflows && !reduceMotion;
  const cycleWidth = contentWidth + gap;
  const additionalCopies =
    shouldLoop && cycleWidth > 0 ? Math.max(2, Math.ceil(viewportWidth / cycleWidth) + 1) : 0;

  useEffect(() => {
    driftDir.value = initialDir;
  }, [driftDir, initialDir]);

  useEffect(() => {
    cycleWidthSv.value = cycleWidth > 0 ? cycleWidth : 0;
    shouldLoopSv.value = shouldLoop;
    viewportWidthSv.value = viewportWidth;
  }, [cycleWidth, cycleWidthSv, shouldLoop, shouldLoopSv, viewportWidth, viewportWidthSv]);

  useEffect(() => {
    if (!shouldLoop || cycleWidth <= 0) {
      cancelAnimation(rawOffset);
      rawOffset.value = 0;
      return undefined;
    }
    if (!isFocused || isInteracting) {
      if (!isFocused) {
        cancelAnimation(rawOffset);
      }
      return undefined;
    }

    const dir = driftDir.value;
    const duration = Math.max(400, (cycleWidth / LOOP_SPEED) * 1000);
    const start = rawOffset.value;
    rawOffset.value = withRepeat(
      withTiming(start + dir * cycleWidth, {
        duration,
        easing: Easing.linear,
      }),
      -1,
      false,
    );

    return () => {
      cancelAnimation(rawOffset);
    };
  }, [cycleWidth, driftDir, isFocused, isInteracting, rawOffset, shouldLoop]);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-8, 8])
        .failOffsetY([-12, 12])
        .onBegin(() => {
          cancelAnimation(rawOffset);
          dragStart.value = rawOffset.value;
          runOnJS(setIsInteracting)(true);
        })
        .onUpdate((event) => {
          if (shouldLoopSv.value) {
            rawOffset.value = dragStart.value + event.translationX;
            return;
          }
          const dim = Math.max(120, viewportWidthSv.value);
          const next = dragStart.value + event.translationX;
          rawOffset.value = (next * dim * 0.55) / (dim + 0.55 * Math.abs(next));
        })
        .onEnd((event) => {
          if (!shouldLoopSv.value) {
            rawOffset.value = withSpring(0, { duration: 300, dampingRatio: 0.9 }, (finished) => {
              if (finished) runOnJS(setIsInteracting)(false);
            });
            return;
          }
          if (Math.abs(event.velocityX) > 40) {
            driftDir.value = event.velocityX > 0 ? 1 : -1;
            rawOffset.value = withDecay({ velocity: event.velocityX, deceleration: 0.995 }, () => {
              runOnJS(setIsInteracting)(false);
            });
          } else {
            if (Math.abs(event.translationX) > 10) {
              driftDir.value = event.translationX > 0 ? 1 : -1;
            }
            runOnJS(setIsInteracting)(false);
          }
        })
        .onFinalize((_event, success) => {
          if (!success) {
            if (!shouldLoopSv.value) {
              rawOffset.value = withSpring(0, { duration: 280, dampingRatio: 1 });
            }
            runOnJS(setIsInteracting)(false);
          }
        }),
    [dragStart, driftDir, rawOffset, shouldLoopSv, viewportWidthSv],
  );

  const animatedTrackStyle = useAnimatedStyle(() => {
    const cycle = cycleWidthSv.value;
    if (!shouldLoopSv.value || cycle <= 0) {
      return { transform: [{ translateX: rawOffset.value }] };
    }
    const wrapped = ((rawOffset.value % cycle) - cycle) % cycle;
    return { transform: [{ translateX: wrapped }] };
  });

  const measureViewport = (event: LayoutChangeEvent) =>
    setViewportWidth(event.nativeEvent.layout.width);
  const measureContent = (event: LayoutChangeEvent) =>
    setContentWidth(event.nativeEvent.layout.width);

  if (reduceMotion) {
    return (
      <RailScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={style}
        testID={testID}
        contentContainerStyle={{ gap, paddingHorizontal: horizontalPadding }}
      >
        {children}
      </RailScrollView>
    );
  }

  return (
    <GestureDetector gesture={panGesture}>
      <View onLayout={measureViewport} style={[{ overflow: "hidden" }, style]} testID={testID}>
        <Animated.View
          style={[
            {
              alignSelf: "flex-start",
              flexDirection: "row",
              gap,
              paddingLeft: shouldLoop ? 0 : horizontalPadding,
            },
            animatedTrackStyle,
          ]}
        >
          <View
            onLayout={measureContent}
            style={{ alignItems: "center", flexDirection: "row", flexShrink: 0, gap }}
          >
            {children}
          </View>
          {Array.from({ length: additionalCopies }, (_, index) => (
            <View
              key={index}
              aria-hidden
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ alignItems: "center", flexDirection: "row", flexShrink: 0, gap }}
            >
              {children}
            </View>
          ))}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
