import type { ReactNode } from "react";
import { View } from "react-native";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppSymbol, AppText, PressableScale, Skeleton } from "@/components/ui";
import { useHungryTheme } from "@/theme";

const PICTURE_SIZE = 88;
const ACTION_SIZE = 44;

export type SearchResultRowProps = {
  title: string;
  /** A dish's stall. Left out on a stall row, whose title is the stall. */
  stallName?: string;
  /** The hawker centre, mall or street. It gives way to the distance when space is short. */
  place?: string;
  /** Leave out when it is not known, or when it is not measured from the diner. */
  distance?: string;
  /** e.g. "Mains around S$6.00" on a stall row. */
  detail?: string;
  /** The price with its source tag. */
  price?: ReactNode;
  /** "4.8 (118)"; left out when nobody has rated it. */
  rating?: string;
  verified?: boolean;
  imageUrl?: string;
  /** Used for the initials tile when there is no picture. */
  logoUrl?: string;
  accessibilityLabel: string;
  onPress: () => void;
  /** Press-in: starts the page's reads before the tap ends. */
  onPressIn?: () => void;
  /** A 44 pt button beside the card, e.g. the save heart. */
  action?: ReactNode;
  testID?: string;
};

/**
 * One dish or stall in a list: name first, picture at the side. It reads the same with or
 * without a photo, because most dishes do not have one. Shared by Search and Quick bites.
 */
export function SearchResultRow({
  title,
  stallName,
  place,
  distance,
  detail,
  price,
  rating,
  verified = false,
  imageUrl,
  logoUrl,
  accessibilityLabel,
  onPress,
  onPressIn,
  action,
  testID,
}: SearchResultRowProps) {
  const { componentCornerCurve, componentRadii, palette, radii, shadows, spacing } =
    useHungryTheme();
  const placeholder = (
    <View
      style={{
        alignItems: "center",
        backgroundColor: palette.orangeLight,
        height: "100%",
        justifyContent: "center",
        width: "100%",
      }}
    >
      <StallLogoMark logoUrl={logoUrl} name={stallName ?? title} size={48} borderWidth={2} />
    </View>
  );

  // The action sits beside the card's button, not inside it: a button inside a button is invalid
  // HTML on web and breaks hydration.
  return (
    <View>
      <PressableScale
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onPress}
        onPressIn={onPressIn}
        testID={testID}
        style={[
          shadows.card,
          {
            alignItems: "center",
            backgroundColor: palette.surface,
            borderRadius: componentRadii.card,
            flexDirection: "row",
            gap: spacing[3],
            padding: spacing[3],
            paddingRight: action ? ACTION_SIZE + spacing[2] : spacing[3],
          },
          componentCornerCurve,
        ]}
      >
        <View
          style={{
            borderRadius: radii.md,
            height: PICTURE_SIZE,
            overflow: "hidden",
            width: PICTURE_SIZE,
          }}
        >
          {imageUrl ? (
            <AccessibleImage
              source={{ uri: imageUrl }}
              contentFit="cover"
              decorative
              fallback={placeholder}
              style={{ height: PICTURE_SIZE, width: PICTURE_SIZE }}
            />
          ) : (
            placeholder
          )}
        </View>
        <View style={{ flex: 1, gap: spacing[0.5] }}>
          <AppText variant="bodyBold" numberOfLines={2}>
            {title}
          </AppText>
          {stallName ? (
            <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
              {stallName}
            </AppText>
          ) : null}
          {place || distance ? (
            <View style={{ flexDirection: "row" }}>
              {place ? (
                <AppText
                  variant="micro"
                  tone="secondary"
                  numberOfLines={1}
                  style={{ flexShrink: 1 }}
                >
                  {place}
                </AppText>
              ) : null}
              {distance ? (
                <AppText variant="micro" tone="secondary" style={{ flexShrink: 0 }}>
                  {place ? `\u00a0· ${distance}` : distance}
                </AppText>
              ) : null}
            </View>
          ) : null}
          {detail ? (
            <AppText variant="micro" tone="secondary" numberOfLines={1}>
              {detail}
            </AppText>
          ) : null}
          {price || rating || verified ? (
            <View
              style={{
                alignItems: "center",
                columnGap: spacing[2],
                flexDirection: "row",
                flexWrap: "wrap",
              }}
            >
              {price}
              {rating ? (
                <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1] }}>
                  <AppSymbol name="rating" color={palette.ratingStar} size={12} />
                  <AppText variant="micro" tone="secondary">
                    {rating}
                  </AppText>
                </View>
              ) : null}
              {verified ? (
                <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
                  Verified
                </AppText>
              ) : null}
            </View>
          ) : null}
        </View>
      </PressableScale>
      {action ? (
        <View
          pointerEvents="box-none"
          style={{
            bottom: 0,
            justifyContent: "center",
            position: "absolute",
            right: spacing[1],
            top: 0,
            width: ACTION_SIZE,
          }}
        >
          {action}
        </View>
      ) : null}
    </View>
  );
}

/** The row's shape while the results load. */
export function SearchResultRowSkeleton() {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: palette.surface,
        borderRadius: componentRadii.card,
        flexDirection: "row",
        gap: spacing[3],
        padding: spacing[3],
      }}
    >
      <Skeleton width={PICTURE_SIZE} height={PICTURE_SIZE} borderRadius={radii.md} />
      <View style={{ flex: 1, gap: spacing[2] }}>
        <Skeleton width="80%" height={16} />
        <Skeleton width="60%" height={12} />
        <Skeleton width="40%" height={12} />
      </View>
    </View>
  );
}
