import type { ComponentType, PropsWithChildren } from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { useHungryTheme } from "@/theme";

type BlurViewProps = PropsWithChildren<{
  intensity?: number;
  tint?: "light" | "dark" | "default";
  style?: StyleProp<ViewStyle>;
}>;

let BlurViewComponent: ComponentType<BlurViewProps> | null = null;
if (Platform.OS === "ios" || Platform.OS === "android") {
  try {
    BlurViewComponent = (require("expo-blur") as { BlurView: ComponentType<BlurViewProps> })
      .BlurView;
  } catch {
    BlurViewComponent = null;
  }
}

export interface GlassSurfaceProps extends PropsWithChildren {
  variant?: "regular" | "elevated";
  intensity?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Unified Liquid Glass container: layers BlurView + translucent glass tint +
 * hairline specular border highlight, and automatically falls back to high-contrast
 * opaque fills when Reduce Transparency is enabled or BlurView is unavailable.
 */
export function GlassSurface({
  children,
  variant = "regular",
  intensity,
  borderRadius,
  style,
  contentStyle,
  testID,
}: GlassSurfaceProps) {
  const { colorScheme, componentCornerCurve, componentRadii, palette, reducedTransparency } =
    useHungryTheme();

  const resolvedRadius = borderRadius ?? componentRadii.card;
  const resolvedTintBg = variant === "elevated" ? palette.glassElevatedBg : palette.glassBg;
  const useBlur = !reducedTransparency && BlurViewComponent !== null && Platform.OS !== "web";
  const resolvedIntensity = intensity ?? (colorScheme === "dark" ? 42 : 52);

  const isLight = colorScheme !== "dark";
  const resolvedBorderColor = reducedTransparency
    ? palette.border
    : isLight
      ? palette.border
      : palette.glassBorderHighlight;

  return (
    <View
      testID={testID}
      style={[
        styles.root,
        {
          borderRadius: resolvedRadius,
          borderCurve: componentCornerCurve.borderCurve,
          borderColor: resolvedBorderColor,
          backgroundColor: useBlur ? resolvedTintBg : palette.glassFallbackBg,
        },
        isLight && !reducedTransparency ? styles.lightElevation : null,
        style,
      ]}
    >
      {useBlur && BlurViewComponent ? (
        <BlurViewComponent
          intensity={resolvedIntensity}
          tint={colorScheme === "dark" ? "dark" : "light"}
          style={[StyleSheet.absoluteFill, { borderRadius: resolvedRadius }]}
        />
      ) : null}
      {contentStyle ? <View style={contentStyle}>{children}</View> : children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    overflow: "hidden",
    borderWidth: 1,
  },
  lightElevation: {
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
});
