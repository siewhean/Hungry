import React from "react";
import { View, StyleProp, ImageStyle } from "react-native";
import { Image } from "expo-image";

import { AppText } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { getMediaCacheKey } from "@/lib/media/mediaResolver";
import { useHungryTheme } from "@/theme";
import { ImageVariant } from "@/types/media";

export interface HungryFoodImageProps {
  assetId: string;
  version?: number;
  variant?: ImageVariant;
  url: string;
  thumbhash?: string | null;
  isAiGenerated?: boolean;
  accessibilityLabel: string;
  style?: StyleProp<ImageStyle>;
  aspectRatio?: number;
  borderRadius?: number;
  showAiBadge?: boolean;
}

/** The fade a photo comes in with; none under Reduce Motion. */
export const HUNGRY_FOOD_IMAGE_FADE_MS = 150;
/** The "Illustration" badge grows with the text size, but no more than this, so it stays a tag. */
const AI_BADGE_MAX_FONT_SCALE = 1.3;

/**
 * Production-ready HungryFoodImage component.
 * Features:
 * - Deterministic, non-colliding memory-disk caching via cacheKey
 * - Fast WebP delivery with a short fade (none under Reduce Motion)
 * - Thumbhash placeholders
 * - Transparent AI illustrative disclosure badge when requested
 * - Never throws or breaks parent screens on image failure
 * Colours come from the theme, so the placeholder and badge follow light and dark mode.
 */
export function HungryFoodImage({
  assetId,
  version = 1,
  variant = "thumb",
  url,
  thumbhash,
  isAiGenerated = false,
  accessibilityLabel,
  style,
  aspectRatio = 1,
  borderRadius = 12,
  showAiBadge = false,
}: HungryFoodImageProps) {
  const { palette, spacing, radii } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const cacheKey = getMediaCacheKey(assetId, variant, version);

  return (
    <View
      style={{
        overflow: "hidden",
        backgroundColor: palette.bgSoft,
        position: "relative",
        borderRadius,
        aspectRatio,
      }}
    >
      <Image
        source={{
          uri: url,
          cacheKey,
        }}
        placeholder={thumbhash ? { thumbhash } : undefined}
        contentFit="cover"
        placeholderContentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={`${assetId}:${variant}:${version}`}
        transition={reduceMotion ? 0 : HUNGRY_FOOD_IMAGE_FADE_MS}
        accessibilityLabel={accessibilityLabel}
        style={[
          { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
          { borderRadius },
          style,
        ]}
      />
      {showAiBadge && isAiGenerated && (
        <View
          style={{
            position: "absolute",
            bottom: spacing[1.5],
            right: spacing[1.5],
            backgroundColor: palette.mediaScrimStrong,
            paddingHorizontal: spacing[1.5],
            paddingVertical: spacing[0.5],
            borderRadius: radii.sm,
          }}
        >
          <AppText
            variant="micro"
            maxFontSizeMultiplier={AI_BADGE_MAX_FONT_SCALE}
            style={{ color: palette.textOnDark }}
          >
            Illustration
          </AppText>
        </View>
      )}
    </View>
  );
}
