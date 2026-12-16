import { View } from "react-native";
import type { ColorValue } from "react-native";
import { LinearGradient } from "expo-linear-gradient";

import { AppText, PressableScale } from "@/components/ui";
import { useHungryTheme } from "@/theme";
import { NoPhotoSymbol, PostDishSymbol } from "./dishSymbols";

type Props = {
  dishName: string;
  height: number;
  /** Optional action so diners can contribute the first real photo of a zero-photo dish. */
  onAddPhoto?: () => void;
};

/**
 * The dish page's hero when there is no photo to show: none were listed, or every one failed to
 * load (a dead link, a bad connection). It fills the hero's height so the page never opens on a
 * blank block, marks the tile clearly as having no photo yet, and carries the same fade into the
 * page as a photo does.
 */
export function DishHeroPlaceholder({ dishName, height, onAddPhoto }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const compact = height <= 180;
  const colors: readonly [ColorValue, ColorValue, ColorValue] = [
    palette.detailHeroGradientStart,
    palette.detailHeroGradientMid,
    palette.bg,
  ];
  return (
    <View style={{ height, width: "100%" }}>
      <View
        accessibilityRole="image"
        accessibilityLabel={`${dishName} photo unavailable`}
        testID="dish-hero-placeholder"
        style={{
          alignItems: "center",
          backgroundColor: palette.surfaceRaised,
          flex: 1,
          gap: spacing[1],
          justifyContent: "center",
          padding: compact ? spacing[3] : spacing[6],
          paddingBottom: compact && onAddPhoto ? spacing[8] : compact ? spacing[3] : spacing[6],
        }}
      >
        <NoPhotoSymbol color={palette.orangeText} size={compact ? 26 : 44} />
        <AppText variant="micro" tone="secondary">
          No photo yet
        </AppText>
      </View>
      <LinearGradient
        pointerEvents="none"
        colors={colors}
        locations={[0, 0.58, 1]}
        style={{
          bottom: 0,
          height: height * 0.45,
          left: 0,
          position: "absolute",
          right: 0,
        }}
      />
      {onAddPhoto ? (
        <View
          style={{
            bottom: spacing[2],
            position: "absolute",
            right: spacing[4],
          }}
        >
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel={`Add a photo of ${dishName}`}
            onPress={onAddPhoto}
            testID="dish-hero-add-photo"
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.pill,
              borderWidth: 1,
              flexDirection: "row",
              gap: spacing[1],
              minHeight: 44,
              paddingHorizontal: spacing[3],
              paddingVertical: spacing[2],
            }}
          >
            <PostDishSymbol color={palette.orangeText} size={14} />
            <AppText variant="micro" style={{ color: palette.text, fontWeight: "700" }}>
              Add photo
            </AppText>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}
