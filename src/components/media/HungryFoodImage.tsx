import React from "react";
import { StyleSheet, View, Text } from "react-native";
import { AccessibleImage, type AccessibleImageProps } from "@/components/ui/AccessibleImage";
import { ImageVariant } from "@/types/media";
import { getMediaCacheKey } from "@/lib/media/mediaResolver";

export interface HungryFoodImageProps {
  assetId: string;
  version?: number;
  variant?: ImageVariant;
  url: string;
  thumbhash?: string | null;
  isAiGenerated?: boolean;
  accessibilityLabel: string;
  style?: AccessibleImageProps["style"];
  aspectRatio?: number;
  borderRadius?: number;
  showAiBadge?: boolean;
}

/**
 * Production-ready HungryFoodImage component.
 * Features:
 * - Deterministic, non-colliding memory-disk caching via cacheKey
 * - Fast WebP delivery with smooth fade transitions
 * - Thumbhash placeholders
 * - Transparent AI illustrative disclosure badge when requested
 * - Never throws or breaks parent screens on image failure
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
  const cacheKey = getMediaCacheKey(assetId, variant, version);

  return (
    <View style={[styles.container, { borderRadius, aspectRatio }]}>
      <AccessibleImage
        source={{
          uri: url,
          cacheKey,
        }}
        placeholder={thumbhash ? { thumbhash } : undefined}
        contentFit="cover"
        placeholderContentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={`${assetId}:${variant}:${version}`}
        transition={150}
        accessibilityLabel={accessibilityLabel}
        style={[
          { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
          { borderRadius },
          style,
        ]}
      />
      {showAiBadge && isAiGenerated && (
        <View style={styles.aiBadge}>
          <Text style={styles.aiBadgeText}>Illustration</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: "hidden",
    backgroundColor: "#F3F4F6",
    position: "relative",
  },
  aiBadge: {
    position: "absolute",
    bottom: 6,
    right: 6,
    backgroundColor: "rgba(0, 0, 0, 0.65)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  aiBadgeText: {
    color: "#FFFFFF",
    fontFamily: "Nunito_600SemiBold",
    fontSize: 10,
    letterSpacing: 0.2,
  },
});
