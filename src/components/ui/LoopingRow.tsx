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
 * A row of chips that drifts sideways by itself. Repeat enough copies to cover the viewport
 * throughout a full cycle, including when the original group is narrower than the screen.
 * With reduced motion it is a plain scrolling row.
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
  const shouldLoop =
    contentWidth > viewportWidth && viewportWidth > 0 && !reduceMotion && isFocused && !isTouching;
  const cycleWidth = contentWidth + gap;
  const additionalCopies =
    contentWidth > viewportWidth && viewportWidth > 0 && !reduceMotion
      ? Math.ceil(viewportWidth / cycleWidth)
      : 0;

  useEffect(() => {
    if (!shouldLoop) {
      offset.setValue(0);
      return undefined;
    }
    const movesRight = direction === "right";
    offset.setValue(movesRight ? -cycleWidth : 0);
    const animation = Animated.loop(
      Animated.timing(offset, {
        toValue: movesRight ? 0 : -cycleWidth,
        duration: (cycleWidth / LOOP_SPEED) * 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    animation.start();
    return () => animation.stop();
  }, [cycleWidth, direction, offset, shouldLoop]);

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
          paddingLeft: shouldLoop ? 0 : horizontalPadding,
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
