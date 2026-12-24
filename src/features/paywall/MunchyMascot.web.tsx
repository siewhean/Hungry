import React, { useId } from "react";
import {
  type ImageSourcePropType,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { useHungryTheme } from "@/theme";
import { BASE_MUNCHY_PREVIEW, NOODLE_COSTUME_BY_SLUG } from "@/features/paywall/munchyCostumes";
import type { NoodleCostumeSlug } from "@/features/paywall/munchyCostumeMeta";
import { useMascotStore } from "@/store/useMascotStore";

export type MunchyMood = "happy" | "excited" | "yummy" | "surprised" | "thinking" | "winking";

export interface MunchyCostume {
  slug: string;
  frontUrl: string;
  backUrl?: string;
}

export interface MunchyMascotProps {
  rivSource?: number;
  fallbackImage?: ImageSourcePropType;
  mood?: MunchyMood;
  costume?: MunchyCostume | null;
  costumeSlug?: NoodleCostumeSlug | null;
  lookX?: number;
  lookY?: number;
  size?: number;
  interactive?: boolean;
  showAura?: boolean;
  showShadow?: boolean;
  entrance?: "none" | "hop";
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Web fallback for MunchyMascot. Renders the static preview image without importing
 * native-only @rive-app/react-native / react-native-nitro-modules.
 */
export const MunchyMascot: React.FC<MunchyMascotProps> = ({
  fallbackImage,
  costumeSlug,
  size = 120,
  interactive = true,
  showAura = false,
  showShadow,
  onPress,
  style,
  testID,
}) => {
  const { palette } = useHungryTheme();
  const auraId = useId().replace(/:/g, "");
  const resolvedShadow = showShadow ?? size >= 72;
  const costumeEntry = costumeSlug ? NOODLE_COSTUME_BY_SLUG[costumeSlug] : null;
  const source: ImageSourcePropType =
    fallbackImage ?? costumeEntry?.previewImage ?? BASE_MUNCHY_PREVIEW;

  const body = (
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
        source={source}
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
        style={[
          { width: size, height: size, alignItems: "center", justifyContent: "center" },
          style,
        ]}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {body}
    </Pressable>
  );
};

export type MunchyEquippedAvatarProps = Omit<MunchyMascotProps, "costumeSlug" | "rivSource">;

export const MunchyEquippedAvatar: React.FC<MunchyEquippedAvatarProps> = (props) => {
  const equippedCostumeSlug = useMascotStore((s) => s.equippedCostumeSlug);
  return <MunchyMascot {...props} costumeSlug={equippedCostumeSlug} />;
};

const styles = StyleSheet.create({
  auraWrap: {
    position: "absolute",
  },
});
