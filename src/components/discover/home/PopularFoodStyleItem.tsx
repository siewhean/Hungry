import { memo, useCallback, useEffect, useState } from "react";
import type { ImageSourcePropType } from "react-native";
import { View } from "react-native";

import { AccessibleImage, AppSymbol, AppText, PressableScale } from "@/components/ui";
import {
  FOOD_STYLE_ITEM_WIDTH,
  getFoodStyleButtonMetrics,
} from "@/components/discover/home/homeLayout";
import type { PopularFoodStyle } from "@/features/discover/popularFoodStyles";
import { confirmHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";
import { RatingStar } from "@/components/ui/RatingStar";

export type PopularFoodStyleItemData = PopularFoodStyle & {
  dish: DishDetail | undefined;
  imageSource: ImageSourcePropType;
  imageUrl: string | undefined;
};

const FOOD_STYLE_FAVOURITE_ACTION = "foodStyleFavourite";

function FoodStyleButton({
  imageSource,
  label,
  isFavourite,
  showPinHint,
  onPressIn,
  onPress,
  onLongPress,
}: {
  imageSource: ImageSourcePropType;
  label: string;
  isFavourite: boolean;
  showPinHint: boolean;
  onPressIn?: () => void;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const theme = useHungryTheme();
  const { palette, radii, shadows } = theme;
  // A bowl whose art fails to load shows a dish symbol, not an empty circle.
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [imageSource]);
  const { bowlSize, buttonHeight, labelGap, labelLineHeight } = getFoodStyleButtonMetrics(theme);

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={
        // showPinHint is edit mode, where a tap pins or unpins instead of searching.
        showPinHint
          ? isFavourite
            ? `Remove ${label} from favourites`
            : `Add ${label} to favourites`
          : isFavourite
            ? `Search for ${label}, favourite`
            : `Search for ${label}`
      }
      accessibilityActions={
        onLongPress
          ? [
              {
                name: FOOD_STYLE_FAVOURITE_ACTION,
                label: isFavourite ? "Remove from favourites" : "Add to favourites",
              },
            ]
          : undefined
      }
      onAccessibilityAction={
        onLongPress
          ? (event) => {
              if (event.nativeEvent.actionName === FOOD_STYLE_FAVOURITE_ACTION) onLongPress();
            }
          : undefined
      }
      onPressIn={onPressIn}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{ alignItems: "center", minHeight: buttonHeight, width: FOOD_STYLE_ITEM_WIDTH }}
    >
      <View style={{ width: bowlSize, height: bowlSize }}>
        <View
          style={[
            shadows.card,
            {
              width: bowlSize,
              height: bowlSize,
              borderRadius: radii.pill,
              borderWidth: 1,
              borderColor: palette.border,
              backgroundColor: palette.surfaceRaised,
            },
          ]}
        >
          <View
            style={{
              width: "100%",
              height: "100%",
              borderRadius: radii.pill,
              overflow: "hidden",
            }}
          >
            {imageFailed ? (
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: palette.bgSoft,
                  flex: 1,
                  justifyContent: "center",
                }}
              >
                <AppSymbol name="dish" size={28} color={palette.textMuted} />
              </View>
            ) : (
              <AccessibleImage
                source={imageSource}
                style={{ width: "100%", height: "100%", borderRadius: radii.pill }}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={120}
                onError={() => setImageFailed(true)}
                decorative
              />
            )}
          </View>
        </View>
        {isFavourite ? (
          <View
            testID="favourite-star"
            style={{
              position: "absolute",
              top: -2,
              right: -2,
              width: 24,
              height: 24,
              borderRadius: radii.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette.surfaceRaised,
              borderWidth: 1,
              borderColor: palette.border,
            }}
          >
            <RatingStar size={14} />
          </View>
        ) : showPinHint ? (
          // Edit mode: a greyed-out star on every dish that is not a favourite yet.
          <View
            testID="favourite-star-empty"
            style={{
              position: "absolute",
              top: -2,
              right: -2,
              width: 24,
              height: 24,
              borderRadius: radii.pill,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette.surfaceRaised,
              borderWidth: 1,
              borderColor: palette.border,
            }}
          >
            <AppSymbol name="ratingEmpty" size={14} color={palette.textMuted} />
          </View>
        ) : null}
      </View>
      <AppText
        variant="bodySmallBold"
        numberOfLines={2}
        adjustsFontSizeToFit
        minimumFontScale={0.84}
        style={{
          color: palette.text,
          lineHeight: labelLineHeight,
          marginTop: labelGap,
          minHeight: labelLineHeight * 2,
          textAlign: "center",
        }}
      >
        {label}
      </AppText>
    </PressableScale>
  );
}

const MemoFoodStyleButton = memo(FoodStyleButton);

export const PopularFoodStyleItem = memo(function PopularFoodStyleItem({
  item,
  isFavourite = false,
  showPinHint = false,
  onPress,
  onPrefetch,
  onToggleFavourite,
}: {
  item: PopularFoodStyleItemData;
  /** Pinned to Home: the label says so for screen readers. */
  isFavourite?: boolean;
  /** While editing favourites: a greyed-out star on the dishes that are not pinned. */
  showPinHint?: boolean;
  onPress: (item: PopularFoodStyleItemData) => void;
  onPrefetch: (item: PopularFoodStyleItemData) => void;
  /** Holding the tile pins it to the front of Popular dishes, or unpins it. */
  onToggleFavourite?: (item: PopularFoodStyleItemData) => void;
}) {
  const handlePressIn = useCallback(() => {
    onPrefetch(item);
  }, [item, onPrefetch]);
  const handlePress = useCallback(() => {
    onPress(item);
  }, [item, onPress]);

  const handleLongPress = useCallback(() => {
    confirmHaptic();
    onToggleFavourite?.(item);
  }, [item, onToggleFavourite]);

  return (
    <MemoFoodStyleButton
      imageSource={item.imageSource}
      label={item.label}
      isFavourite={isFavourite}
      showPinHint={showPinHint}
      onPressIn={handlePressIn}
      onPress={handlePress}
      onLongPress={onToggleFavourite ? handleLongPress : undefined}
    />
  );
});
