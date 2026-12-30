import React from "react";
import { StyleSheet, View } from "react-native";
import { AccessibleImage, type AccessibleImageProps } from "@/components/ui/AccessibleImage";
import { Badge } from "@/components/ui/Badge";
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
        <Badge
          label="Illustration"
          tone="photo"
          style={{ bottom: 6, position: "absolute", right: 6 }}
        />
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
});
