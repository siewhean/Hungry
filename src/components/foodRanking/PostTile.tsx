import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { AccessibleImage, AppSymbol, AppText } from "@/components/ui";
import { portfolioPostImage } from "@/features/foodPortfolio/foodPortfolioLoaders";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { PlaceBadge } from "./PlaceBadge";

/** One dish as a photo tile (or its name when there is no photo). Profile grid and ranking cards. */
export function PostTile({
  post,
  label,
  onPress,
  onLongPress,
  place,
  badgeSize = 40,
  onlyMe = false,
  showCaption = true,
  testID,
}: {
  post: Bite;
  label: string;
  onPress?: () => void;
  /** The owner's entry actions (also offered to screen readers). */
  onLongPress?: () => void;
  /** Its place in a ranking: a medal for the first three, then a number. */
  place?: number;
  /** How big the medal is. */
  badgeSize?: number;
  /** An Only me entry: shows a lock. */
  onlyMe?: boolean;
  /** Names the dish on a tile without a photo; off where the name already sits under the tile. */
  showCaption?: boolean;
  testID?: string;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  // A third of a 320pt phone only has room for the dish name.
  const showStall = useWindowDimensions().width >= 360;
  const image = portfolioPostImage(post);
  // Remembers which photo failed, so a new photo on the same tile gets its own try.
  const [failedImage, setFailedImage] = useState<string>();
  const tile = (
    <View style={{ flex: 1, backgroundColor: palette.bgSoft }}>
      {image && image !== failedImage ? (
        <AccessibleImage
          decorative
          onError={() => setFailedImage(image)}
          source={{ uri: image }}
          style={{ width: "100%", height: "100%" }}
          contentFit="cover"
        />
      ) : (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            gap: spacing[1],
            padding: spacing[2],
          }}
        >
          <AppSymbol name="dish" size={showCaption ? 20 : 28} color={palette.accentText} />
          {showCaption ? (
            <>
              <AppText
                variant="micro"
                numberOfLines={2}
                style={{ fontWeight: "700", textAlign: "center" }}
              >
                {post.dishName || "Dish"}
              </AppText>
              {showStall && post.venueName ? (
                <AppText
                  variant="micro"
                  tone="secondary"
                  numberOfLines={1}
                  style={{ textAlign: "center" }}
                >
                  {post.venueName}
                </AppText>
              ) : null}
            </>
          ) : null}
        </View>
      )}
      {place ? <PlaceBadge place={place} size={badgeSize} /> : null}
      {onlyMe ? (
        <View
          style={{
            position: "absolute",
            top: 6,
            left: 6,
            width: 24,
            height: 24,
            borderRadius: radii.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderWidth: 1,
          }}
        >
          <AppSymbol name="profilePrivate" size={13} color={palette.textSecondary} />
        </View>
      ) : null}
    </View>
  );
  if (!onPress) return tile;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={
        onLongPress ? [{ name: "longpress", label: "Picks and who can see it" }] : undefined
      }
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "longpress") onLongPress?.();
      }}
      onPress={onPress}
      onLongPress={onLongPress}
      testID={testID}
      style={{ flex: 1 }}
    >
      {tile}
    </Pressable>
  );
}
