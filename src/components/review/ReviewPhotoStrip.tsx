import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { resolveThumbnailImageUrl } from "@/lib/services/catalog/media";
import { useHungryTheme } from "@/theme";
import { AccessibleImage, AppText } from "../ui";
import { ReviewPhotoViewer } from "./ReviewPhotoViewer";

interface ReviewPhotoStripProps {
  photos: readonly string[];
  /** Optional 480w thumbnails aligned with `photos`; strip tiles render thumbnails while full-screen viewer opens `photos`. */
  thumbnails?: readonly string[];
  /** Names the photos for screen readers, e.g. the dish or the reviewer. */
  subject: string;
  size?: number;
  /** A title above the row ("Photos from reviews"). It goes with the row when no photo is left. */
  heading?: string;
  /** Horizontal parent padding to bleed past so the strip scrolls edge-to-edge. */
  bleedHorizontal?: number;
}

/**
 * A row of a review's photos (signed URLs from the reviews service). Small strip tiles load the
 * 480w thumbnail when available to conserve bandwidth, while tapping a tile opens the full
 * resolution photo in `ReviewPhotoViewer`.
 */
export function ReviewPhotoStrip({
  photos,
  thumbnails,
  subject,
  size = 72,
  heading,
  bleedHorizontal = 0,
}: ReviewPhotoStripProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [failedFullUrls, setFailedFullUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [failedThumbUrls, setFailedThumbUrls] = useState<ReadonlySet<string>>(() => new Set());

  const pairs = photos
    .map((url, idx) => {
      const cleanFull = url.trim();
      const resolvedThumb = resolveThumbnailImageUrl(cleanFull, thumbnails?.[idx]);
      const tileUrl =
        resolvedThumb && !failedThumbUrls.has(resolvedThumb) ? resolvedThumb : cleanFull;
      return { fullUrl: cleanFull, tileUrl };
    })
    .filter((pair) => pair.fullUrl.length > 0 && !failedFullUrls.has(pair.fullUrl));

  if (pairs.length === 0) return null;

  const fullUrls = pairs.map((pair) => pair.fullUrl);
  const handleTileError = (pair: { fullUrl: string; tileUrl: string }) => {
    if (pair.tileUrl !== pair.fullUrl) {
      setFailedThumbUrls((current) =>
        current.has(pair.tileUrl) ? current : new Set(current).add(pair.tileUrl),
      );
      return;
    }
    setFailedFullUrls((current) =>
      current.has(pair.fullUrl) ? current : new Set(current).add(pair.fullUrl),
    );
  };

  const strip = (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={bleedHorizontal > 0 ? { marginHorizontal: -bleedHorizontal } : undefined}
        contentContainerStyle={{
          gap: spacing[2],
          ...(bleedHorizontal > 0 ? { paddingHorizontal: bleedHorizontal } : {}),
        }}
      >
        {pairs.map((pair, index) => (
          <Pressable
            key={`${pair.fullUrl}-${index}`}
            accessibilityRole="button"
            accessibilityLabel={`Photo ${index + 1} of ${pairs.length}, ${subject}`}
            accessibilityHint="Opens the photo full screen"
            onPress={() => setViewerIndex(index)}
          >
            <AccessibleImage
              source={{ uri: pair.tileUrl }}
              contentFit="cover"
              decorative
              onError={() => handleTileError(pair)}
              style={{
                backgroundColor: palette.surfaceRaised,
                borderRadius: radii.md,
                height: size,
                width: size,
              }}
            />
          </Pressable>
        ))}
      </ScrollView>
      {viewerIndex !== null ? (
        <ReviewPhotoViewer
          photos={fullUrls}
          initialIndex={Math.min(viewerIndex, fullUrls.length - 1)}
          label={subject}
          onPhotoError={(failedUrl) =>
            setFailedFullUrls((current) =>
              current.has(failedUrl) ? current : new Set(current).add(failedUrl),
            )
          }
          onClose={() => setViewerIndex(null)}
        />
      ) : null}
    </>
  );
  if (!heading) return strip;
  return (
    <View style={{ gap: spacing[2] }}>
      <AppText variant="bodySmall" style={{ fontWeight: "800" }}>
        {heading}
      </AppText>
      {strip}
    </View>
  );
}
