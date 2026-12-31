import { useState, type ReactNode } from "react";
import { View } from "react-native";

import { DISH_PHOTO_ASPECT, DishPhotoBanner } from "@/components/dish/DishPhotoBanner";
import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AppSymbol, AppText, PressableScale, Skeleton } from "@/components/ui";
import { useHungryTheme } from "@/theme";
import { RatingStar } from "@/components/ui/RatingStar";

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
  /** "card" leads with a full-width dish photo when present; "list" always uses the compact horizontal row. */
  layout?: "card" | "list";
  accessibilityLabel: string;
  onPress: () => void;
  /** Press-in: starts the page's reads before the tap ends. */
  onPressIn?: () => void;
  /** A 44 pt button beside the card, e.g. the save heart. */
  action?: ReactNode;
  testID?: string;
};

/**
 * One dish or stall in a list. A photo leads, full width, so people see the food before they
 * read. Without one (or when it fails to load) it is a short row beside the stall's logo or
 * initials. Shared by Search and Quick bites.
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
  layout = "card",
  accessibilityLabel,
  onPress,
  onPressIn,
  action,
  testID,
}: SearchResultRowProps) {
  const { componentCornerCurve, componentRadii, palette, radii, shadows, spacing } =
    useHungryTheme();
  const [failedUrl, setFailedUrl] = useState<string>();
  const photo =
    layout === "list" ? undefined : imageUrl && imageUrl !== failedUrl ? imageUrl : undefined;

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
            backgroundColor: palette.surface,
            borderRadius: componentRadii.card,
          },
          photo
            ? null
            : {
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[3],
                padding: spacing[3],
                paddingRight: action ? ACTION_SIZE + spacing[2] : spacing[3],
              },
          componentCornerCurve,
        ]}
      >
        {photo ? (
          <DishPhotoBanner
            priority="high"
            uri={photo}
            onError={() => setFailedUrl(photo)}
            style={{
              borderTopLeftRadius: componentRadii.card,
              borderTopRightRadius: componentRadii.card,
            }}
          />
        ) : (
          <View
            style={{
              alignItems: "center",
              backgroundColor: palette.orangeLight,
              borderRadius: radii.md,
              height: PICTURE_SIZE,
              justifyContent: "center",
              width: PICTURE_SIZE,
            }}
          >
            <StallLogoMark logoUrl={logoUrl} name={stallName ?? title} size={48} borderWidth={2} />
          </View>
        )}
        <View style={{ gap: spacing[0.5], ...(photo ? { padding: spacing[3] } : { flex: 1 }) }}>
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
                  <RatingStar size={12} />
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
            alignItems: "center",
            justifyContent: "center",
            position: "absolute",
            width: ACTION_SIZE,
            ...(photo
              ? {
                  backgroundColor: palette.surface,
                  borderRadius: radii.pill,
                  height: ACTION_SIZE,
                  right: spacing[2],
                  top: spacing[2],
                }
              : { bottom: 0, right: spacing[1], top: 0 }),
          }}
        >
          {action}
        </View>
      ) : null}
    </View>
  );
}

/** The photo card's or compact list row's shape while the results load. */
export function SearchResultRowSkeleton({ compact = false }: { compact?: boolean } = {}) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  if (compact) {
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
          <Skeleton width="75%" height={16} />
          <Skeleton width="55%" height={12} />
          <Skeleton width="40%" height={12} />
        </View>
      </View>
    );
  }
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderRadius: componentRadii.card,
        overflow: "hidden",
      }}
    >
      <View style={{ aspectRatio: DISH_PHOTO_ASPECT }}>
        <Skeleton width="100%" height="100%" borderRadius={0} />
      </View>
      <View style={{ gap: spacing[2], padding: spacing[3] }}>
        <Skeleton width="80%" height={16} />
        <Skeleton width="60%" height={12} />
        <Skeleton width="40%" height={12} />
      </View>
    </View>
  );
}
