import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { useHungryTheme } from "@/theme";

/** Wide enough to recognise the food at a glance, short enough that the next card shows. */
export const DISH_PHOTO_ASPECT = 16 / 10;

/**
 * The full-width photo at the top of a dish card. The caller draws its own layout without a
 * photo, so a photo that fails to load is reported through `onError` instead of leaving a gap.
 */
export function DishPhotoBanner({
  uri,
  onError,
  children,
  style,
  testID,
}: {
  uri: string;
  onError: () => void;
  /** Drawn over the photo, e.g. a badge. */
  children?: ReactNode;
  /** The card's own corners. */
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { palette } = useHungryTheme();
  return (
    <View
      style={[
        {
          aspectRatio: DISH_PHOTO_ASPECT,
          backgroundColor: palette.bgSoft,
          overflow: "hidden",
          width: "100%",
        },
        style,
      ]}
    >
      <AccessibleImage
        testID={testID}
        source={{ uri }}
        recyclingKey={uri}
        contentFit="cover"
        decorative
        transition={0}
        onError={onError}
        style={{ height: "100%", width: "100%" }}
      />
      {children}
    </View>
  );
}
