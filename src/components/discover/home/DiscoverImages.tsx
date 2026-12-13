import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import { Utensils } from "@/components/ui/appSymbolIcons";

import { AccessibleImage } from "@/components/ui";
import { STALL_ROW_THUMBNAIL_SIZE } from "@/components/discover/home/homeLayout";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { preferThumbnailVariantUrl } from "@/lib/services/catalog/media";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import type { VenueSummary } from "@/types/domain";
import { AppSymbol } from "@/components/ui/AppSymbol";

function DiscoverDishImagePlaceholder({
  accessibilityLabel,
  iconSize,
  style,
}: {
  accessibilityLabel: string;
  iconSize: number;
  style: StyleProp<ViewStyle>;
}) {
  const { palette } = useHungryTheme();

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      style={[
        {
          alignItems: "center",
          backgroundColor: palette.bgSoft,
          justifyContent: "center",
          overflow: "hidden",
        },
        style,
      ]}
    >
      <AppSymbol
        name="fork.knife"
        fallback={Utensils}
        size={Math.min(iconSize, 24)}
        color={palette.textMuted}
      />
    </View>
  );
}

export function DiscoverBiteImage({
  bite,
  height,
  onDisplay,
  onSourceChange,
}: {
  bite: Bite;
  height: number;
  onDisplay?: (source: string) => void;
  onSourceChange?: (source: string | undefined) => void;
}) {
  const imageUrls = useMemo(
    () =>
      [bite.photoUrl, ...(bite.mediaUrls ?? [])]
        .flatMap((raw) => {
          const trimmed = raw.trim();
          if (!trimmed) return [];
          const thumb = preferThumbnailVariantUrl(trimmed);
          return thumb !== trimmed ? [thumb, trimmed] : [trimmed];
        })
        .filter((imageUrl, index, list) => list.indexOf(imageUrl) === index),
    [bite.mediaUrls, bite.photoUrl],
  );
  const [failedUrls, setFailedUrls] = useState<readonly string[]>([]);
  const imageSignature = imageUrls.join("\u001f");
  const activeImageUrl = imageUrls.find((imageUrl) => !failedUrls.includes(imageUrl));

  useEffect(() => {
    setFailedUrls([]);
  }, [imageSignature]);

  useLayoutEffect(() => {
    onSourceChange?.(activeImageUrl);
  }, [activeImageUrl, onSourceChange]);

  if (activeImageUrl) {
    const imageKey = `${bite.dishId}:${activeImageUrl}`;
    return (
      <AccessibleImage
        key={imageKey}
        recyclingKey={imageKey}
        source={{ uri: activeImageUrl }}
        style={{ height, width: "100%" }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={0}
        onDisplay={onDisplay ? () => onDisplay(activeImageUrl) : undefined}
        onError={() => {
          setFailedUrls((current) =>
            current.includes(activeImageUrl) ? current : [...current, activeImageUrl],
          );
        }}
        decorative
      />
    );
  }

  return (
    <DiscoverDishImagePlaceholder
      accessibilityLabel={`${bite.dishName} photo unavailable`}
      iconSize={36}
      style={{ height, width: "100%" }}
    />
  );
}

export function DiscoverStallThumbnail({ venue }: { venue: VenueSummary }) {
  return (
    <StallLogoMark
      borderWidth={2}
      logoUrl={venue.logoUrl}
      name={venue.name}
      size={STALL_ROW_THUMBNAIL_SIZE}
    />
  );
}
