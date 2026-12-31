import { View } from "react-native";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppSymbol, AppText, PressableScale } from "@/components/ui";
import { useHungryTheme } from "@/theme";

/** Height of the picture band at the top of a stall card. */
export const STALL_RAIL_IMAGE_HEIGHT = 180;

/**
 * A 2- or 3-dish signature spread mosaic used as a stall card hero when no storefront cover
 * photo (`venue.imageUrl`) is available. Keeps individual dish photos distinct instead of
 * pretending one dish is the entire stall.
 */
export function StallSpreadMosaic({
  urls,
  height,
  gap = 2,
}: {
  urls: string[];
  height: number;
  gap?: number;
}) {
  const tiles = urls.slice(0, 3);
  if (tiles.length < 2) return null;

  if (tiles.length === 2) {
    return (
      <View style={{ flexDirection: "row", gap, height, width: "100%" }}>
        {tiles.map((uri) => (
          <AccessibleImage
            key={uri}
            source={{ uri }}
            style={{ flex: 1, height: "100%" }}
            contentFit="cover"
            cachePolicy="memory-disk"
            transition={120}
            decorative
          />
        ))}
      </View>
    );
  }

  return (
    <View style={{ flexDirection: "row", gap, height, width: "100%" }}>
      <AccessibleImage
        source={{ uri: tiles[0] }}
        style={{ flex: 1.25, height: "100%" }}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={120}
        decorative
      />
      <View style={{ flex: 1, gap, height: "100%" }}>
        <AccessibleImage
          source={{ uri: tiles[1] }}
          style={{ flex: 1, width: "100%" }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={120}
          decorative
        />
        <AccessibleImage
          source={{ uri: tiles[2] }}
          style={{ flex: 1, width: "100%" }}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={120}
          decorative
        />
      </View>
    </View>
  );
}

interface StallRailCardProps {
  name: string;
  /** Verified stall cover photo; when missing, `spreadImageUrls` or the logo is shown. */
  imageUrl?: string;
  /** Up to 3 distinct dish photos for a signature-spread mosaic when `imageUrl` is absent. */
  spreadImageUrls?: string[];
  logoUrl?: string;
  /** The top dish's rating; hidden while it has no reviews. */
  rating?: number;
  openLabel?: string;
  /** Keep the opening line's place when there is no label, so the location sits on the same line on every card. */
  reserveOpenLine?: boolean;
  /** Building and unit, on a line of its own. */
  locationLabel?: string;
  /** A last line: "Be the first to review" (accent) or "Menu coming soon". */
  note?: { text: string; accent?: boolean };
  width: number;
  imageHeight?: number;
  /** Closed stalls are dimmed, not hidden. */
  dimmed?: boolean;
  accessibilityLabel: string;
  onPress: () => void;
  onPressIn?: () => void;
  /** Long press, or the screen reader's action: "Not for me" on a recommendation. */
  onOptions?: () => void;
}

const STALL_OPTIONS_ACTION = "stallOptions";

/**
 * A stall in one of Home's sideways rails: a picture on top (the food, with the stall's logo
 * badge on it, or the logo alone when there is no photo) and the name, rating, opening line and
 * location underneath. Taller than the old logo-and-text row so the stall is easy to recognise.
 */
export function StallRailCard({
  name,
  imageUrl,
  spreadImageUrls,
  logoUrl,
  rating,
  openLabel,
  reserveOpenLine = false,
  locationLabel,
  note,
  width,
  imageHeight,
  dimmed = false,
  accessibilityLabel,
  onPress,
  onPressIn,
  onOptions,
}: StallRailCardProps) {
  const { colorScheme, componentRadii, palette, radii, shadows, spacing, typography } =
    useHungryTheme();
  const resolvedImageHeight = imageHeight ?? width;
  const microLine = typography.micro.lineHeight;
  const footerMinHeight = typography.bodySmall.lineHeight + microLine * 3 + spacing[2] * 2 + 4;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onPressIn={onPressIn}
      onLongPress={onOptions}
      accessibilityActions={
        onOptions ? [{ name: STALL_OPTIONS_ACTION, label: "Not for me" }] : undefined
      }
      onAccessibilityAction={
        onOptions
          ? (event) => {
              if (event.nativeEvent.actionName === STALL_OPTIONS_ACTION) onOptions();
            }
          : undefined
      }
      testID="stall-rail-card"
      style={[
        shadows.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: colorScheme === "dark" ? 0 : 1,
          opacity: dimmed ? 0.7 : 1,
          overflow: "hidden",
          width,
        },
      ]}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette.bgSoft,
          height: resolvedImageHeight,
          justifyContent: "center",
        }}
      >
        {imageUrl ? (
          <>
            <AccessibleImage
              source={{ uri: imageUrl }}
              style={{ height: resolvedImageHeight, width: "100%" }}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={120}
              decorative
            />
            <StallLogoMark
              borderWidth={2}
              logoUrl={logoUrl}
              name={name}
              size={40}
              style={{ bottom: spacing[2], left: spacing[2], position: "absolute" }}
            />
          </>
        ) : spreadImageUrls && spreadImageUrls.length >= 2 ? (
          <>
            <StallSpreadMosaic urls={spreadImageUrls} height={resolvedImageHeight} />
            <StallLogoMark
              borderWidth={2}
              logoUrl={logoUrl}
              name={name}
              size={40}
              style={{ bottom: spacing[2], left: spacing[2], position: "absolute" }}
            />
          </>
        ) : (
          <StallLogoMark borderWidth={3} logoUrl={logoUrl} name={name} size={72} />
        )}
      </View>
      <View
        style={{
          gap: 1,
          minHeight: footerMinHeight,
          justifyContent: "flex-start",
          paddingHorizontal: spacing[3],
          paddingVertical: spacing[2],
        }}
      >
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          <AppText
            variant="bodySmall"
            style={{ flexShrink: 1, fontWeight: "800" }}
            numberOfLines={1}
          >
            {name}
          </AppText>
          {rating !== undefined ? (
            <View
              accessibilityLabel={`Rated ${rating.toFixed(1)}`}
              style={{
                alignItems: "center",
                backgroundColor: palette.bgSoft,
                borderRadius: radii.pill,
                flexDirection: "row",
                flexShrink: 0,
                gap: 2,
                paddingHorizontal: spacing[2],
                paddingVertical: 2,
              }}
            >
              <AppSymbol name="rating" size={11} color={palette.ratingStar} />
              <AppText variant="micro">{rating.toFixed(1)}</AppText>
            </View>
          ) : null}
        </View>
        {openLabel ? (
          <AppText variant="micro" tone="secondary" numberOfLines={1}>
            {openLabel}
          </AppText>
        ) : reserveOpenLine ? (
          <AppText
            variant="micro"
            tone="secondary"
            numberOfLines={1}
            accessibilityElementsHidden
            importantForAccessibility="no"
            testID="stall-rail-card-open-spacer"
          >
            {" "}
          </AppText>
        ) : null}
        {locationLabel ? (
          <AppText variant="micro" tone="secondary" numberOfLines={1}>
            {locationLabel}
          </AppText>
        ) : null}
        {note ? (
          <AppText variant="micro" tone={note.accent ? "accent" : "secondary"} numberOfLines={1}>
            {note.text}
          </AppText>
        ) : null}
      </View>
    </PressableScale>
  );
}
