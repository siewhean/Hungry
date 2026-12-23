import React, { useId } from "react";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { BAO_LOOK_META, type BaoLookSlug } from "@/features/mascot/baoAssets";
import { useHungryTheme } from "@/theme";

export interface BaoMascotProps {
  motion?: "BaoChoice" | "BaoWave" | "BaoCheer" | "BaoIdle";
  reactionKey?: string | number;
  look?: BaoLookSlug;
  size?: number;
  interactive?: boolean;
  showAura?: boolean;
  showShadow?: boolean;
  entrance?: "none" | "hop";
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

export interface BaoAvatarStillProps {
  testID?: string;
  look?: BaoLookSlug;
  size?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Web fallback for BaoAvatarStill.
 */
export function BaoAvatarStill({
  look = "classic",
  testID,
  size = 44,
  accessibilityLabel,
  style,
}: BaoAvatarStillProps) {
  const meta = BAO_LOOK_META[look] ?? BAO_LOOK_META.classic;
  return (
    <View
      testID={testID}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {accessibilityLabel ? (
        <AccessibleImage
          source={meta.stillAsset}
          style={{ width: size, height: size }}
          contentFit="contain"
          accessibilityLabel={accessibilityLabel}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <AccessibleImage
          source={meta.stillAsset}
          style={{ width: size, height: size }}
          contentFit="contain"
          decorative
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

/**
 * Web fallback for BaoMascot. Renders the bundled transparent RGBA PNG still
 * without importing native-only @rive-app/react-native / react-native-nitro-modules.
 */
export function BaoMascot({
  look = "classic",
  size = 120,
  interactive = true,
  showAura = false,
  showShadow,
  onPress,
  style,
  testID,
  accessibilityLabel,
}: BaoMascotProps) {
  const { palette } = useHungryTheme();
  const meta = BAO_LOOK_META[look] ?? BAO_LOOK_META.classic;
  const resolvedShadow = showShadow ?? size >= 72;
  const auraId = useId().replace(/:/g, "");

  const stageBody = (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {showAura ? (
        <View style={[styles.auraWrap, { width: size * 1.4, height: size * 1.4 }]}>
          <Svg width={size * 1.4} height={size * 1.4}>
            <Defs>
              <RadialGradient id={auraId} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={palette.orange} stopOpacity={0.22} />
                <Stop offset="100%" stopColor={palette.orange} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${auraId})`} />
          </Svg>
        </View>
      ) : null}

      {resolvedShadow ? (
        <View
          style={{
            position: "absolute",
            bottom: Math.round(size * 0.04),
            width: Math.round(size * 0.56),
            height: Math.max(6, Math.round(size * 0.09)),
            borderRadius: 999,
            backgroundColor: palette.navy,
            opacity: 0.14,
          }}
        />
      ) : null}

      <AccessibleImage
        source={meta.stillAsset}
        style={{ width: size, height: size }}
        contentFit="contain"
        decorative
        accessibilityIgnoresInvertColors
      />
    </View>
  );

  if (!interactive && !onPress) {
    return (
      <View
        testID={testID}
        accessibilityLabel={accessibilityLabel ?? meta.fullName}
        accessible={Boolean(accessibilityLabel)}
        style={[
          { width: size, height: size, alignItems: "center", justifyContent: "center" },
          style,
        ]}
      >
        {stageBody}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${meta.fullName}, tap to interact`}
      onPress={onPress}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {stageBody}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  auraWrap: {
    position: "absolute",
  },
});
