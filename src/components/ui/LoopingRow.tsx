import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { NavigationContext } from "@react-navigation/native";
import {
  Animated,
  Easing,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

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
 * A row of chips that drifts sideways by itself, with enough copies to cover the viewport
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
  const [isTouching, setIsTouching] = useState(false);
  const isFocused = useOptionalIsFocused();
  const offset = useRef(new Animated.Value(0)).current;
  const offsetValueRef = useRef(0);
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const overflows = viewportWidth > 0 && contentWidth + horizontalPadding * 2 > viewportWidth;
  const canLoop = overflows && !reduceMotion && isFocused;
  const cycleWidth = contentWidth + gap;
  const additionalCopies =
    overflows && !reduceMotion && cycleWidth > 0
      ? Math.max(2, Math.ceil(viewportWidth / cycleWidth) + 1)
      : 0;

  useEffect(() => {
    const id = offset.addListener(({ value }) => {
      offsetValueRef.current = value;
    });
    return () => offset.removeListener(id);
  }, [offset]);

  useEffect(() => {
    if (!canLoop || cycleWidth <= 0) {
      animationRef.current?.stop();
      animationRef.current = null;
      offset.setValue(0);
      offsetValueRef.current = 0;
      return undefined;
    }
    if (isTouching) {
      // Freeze cleanly in place under the user's finger instead of jumping back to x=0.
      animationRef.current?.stop();
      animationRef.current = null;
      return undefined;
    }

    const movesRight = direction === "right";
    const startVal = movesRight ? -cycleWidth : 0;
    const endVal = movesRight ? 0 : -cycleWidth;
    const current = offsetValueRef.current;
    const inRange = movesRight
      ? current >= -cycleWidth && current < 0
      : current <= 0 && current > -cycleWidth;
    const resumeFrom = inRange ? current : startVal;
    const remainingFraction = Math.max(0.05, Math.abs(endVal - resumeFrom) / cycleWidth);
    const totalDuration = (cycleWidth / LOOP_SPEED) * 1000;

    offset.setValue(resumeFrom);
    let cancelled = false;
    const firstLeg = Animated.timing(offset, {
      toValue: endVal,
      duration: totalDuration * remainingFraction,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    animationRef.current = firstLeg;
    firstLeg.start(({ finished }) => {
      if (!finished || cancelled) return;
      offset.setValue(startVal);
      const loopAnim = Animated.loop(
        Animated.timing(offset, {
          toValue: endVal,
          duration: totalDuration,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      );
      animationRef.current = loopAnim;
      loopAnim.start();
    });

    return () => {
      cancelled = true;
      animationRef.current?.stop();
      animationRef.current = null;
    };
  }, [canLoop, cycleWidth, direction, isTouching, offset]);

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
    <View
      onLayout={measureViewport}
      onTouchStart={() => setIsTouching(true)}
      onTouchEnd={() => setIsTouching(false)}
      onTouchCancel={() => setIsTouching(false)}
      style={[{ overflow: "hidden" }, style]}
      testID={testID}
    >
      <Animated.View
        style={{
          alignSelf: "flex-start",
          flexDirection: "row",
          gap,
          paddingLeft: canLoop ? 0 : horizontalPadding,
          transform: [{ translateX: offset }],
        }}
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
  );
}
