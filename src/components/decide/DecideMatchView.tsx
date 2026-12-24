import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { AccessibleImage, AppSymbol, AppText, Button, PressableScale } from "@/components/ui";
import type { DishDetail } from "@/types/domain";
import { useHungryTheme } from "@/theme";

import { DecideNoPhotoBand, useDishPhoto } from "./DecideCard";

/** The band only names the stall, so it is shorter than a photo. */
const NO_PHOTO_HEADER_HEIGHT = 180;

/** One stall that sells the matched dish, from the pool already loaded (no extra reads). */
export interface DecideMatchRow {
  dish: DishDetail;
  stallName: string;
  /** "Maxwell Food Centre · #01-23" */
  place?: string;
  logoUrl?: string;
  walkMinutes?: number;
  openTag?: string;
  price: string;
}

/** "Directions · 6 min walk", or plain "Directions" with no distance. */
export function decideDirectionsLabel(walkMinutes: number | undefined): string {
  return walkMinutes ? `Directions · ${walkMinutes} min walk` : "Directions";
}

function CircleButton({
  label,
  symbol,
  onPress,
  selected,
}: {
  label: string;
  symbol: "close" | "save" | "saved" | "share";
  onPress: () => void;
  selected?: boolean;
}) {
  const { palette, radii } = useHungryTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={{
        alignItems: "center",
        backgroundColor: palette.mediaScrim,
        borderRadius: radii.pill,
        height: 44,
        justifyContent: "center",
        width: 44,
      }}
    >
      <AppSymbol
        name={symbol}
        color={symbol === "saved" ? palette.orange : palette.textOnDark}
        size={20}
        weight="semibold"
      />
    </PressableScale>
  );
}

/**
 * "It's a match": shown after a swipe right. The dish's photo with Close, Save and Share, then up
 * to three stalls nearby that sell it (the swiped one first). Picking a row points Directions and
 * "See the menu" at that stall. "Keep swiping" goes back to the deck.
 */
export function DecideMatchView({
  dish,
  rows,
  selectedId,
  isSaved,
  onSelect,
  onClose,
  onSave,
  onShare,
  onDirections,
  onSeeMenu,
  onOpenDish,
}: {
  dish: DishDetail;
  rows: DecideMatchRow[];
  selectedId: string;
  isSaved: boolean;
  onSelect: (dishId: string) => void;
  onClose: () => void;
  onSave: () => void;
  onShare: () => void;
  onDirections: () => void;
  onSeeMenu: () => void;
  onOpenDish: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const selected = rows.find((row) => row.dish.id === selectedId) ?? rows[0];
  const { hasPhoto, onPhotoError } = useDishPhoto(dish);
  const swiped = rows.find((row) => row.dish.id === dish.id) ?? rows[0];

  return (
    <View style={{ backgroundColor: palette.navy, flex: 1 }} testID="decide-match">
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing[6] }}>
        <View
          style={{
            height: (hasPhoto ? 300 : NO_PHOTO_HEADER_HEIGHT) + insets.top,
            overflow: "hidden",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`See ${dish.name} and its reviews`}
            onPress={onOpenDish}
            style={{ flex: 1 }}
          >
            {hasPhoto ? (
              <>
                <AccessibleImage
                  source={{ uri: dish.imageUrl }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  decorative
                  onError={onPhotoError}
                />
                <LinearGradient
                  colors={[palette.mediaScrimSoft, "transparent", palette.navy]}
                  locations={[0, 0.4, 1]}
                  style={{ bottom: 0, left: 0, position: "absolute", right: 0, top: 0 }}
                />
              </>
            ) : (
              <DecideNoPhotoBand
                stallName={swiped?.stallName ?? dish.venueName}
                logoUrl={swiped?.logoUrl}
                height={NO_PHOTO_HEADER_HEIGHT + insets.top}
                logoSize={96}
              />
            )}
          </Pressable>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              left: spacing[4],
              position: "absolute",
              right: spacing[4],
              top: insets.top + spacing[2],
            }}
          >
            <CircleButton label="Close" symbol="close" onPress={onClose} />
            <View style={{ flexDirection: "row", gap: spacing[2] }}>
              <CircleButton
                label={
                  isSaved ? `Remove ${selected.dish.name} from saved` : `Save ${selected.dish.name}`
                }
                symbol={isSaved ? "saved" : "save"}
                selected={isSaved}
                onPress={onSave}
              />
              <CircleButton label={`Share ${dish.name}`} symbol="share" onPress={onShare} />
            </View>
          </View>
        </View>

        <View
          style={{
            gap: spacing[4],
            paddingHorizontal: spacing[4],
            paddingTop: hasPhoto ? 0 : spacing[4],
          }}
        >
          <View style={{ gap: spacing[1] }}>
            <AppText
              variant="bodySmallBold"
              accessibilityRole="header"
              style={{ color: palette.orange, letterSpacing: 1.5 }}
            >
              {"IT'S A MATCH"}
            </AppText>
            <AppText variant="displayBold" style={{ color: palette.textOnDark }}>
              {dish.name}
            </AppText>
          </View>

          <View
            style={{
              alignItems: "baseline",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <AppText variant="h3" style={{ color: palette.textOnDark }}>
              Eat it at
            </AppText>
            <AppText variant="bodySmall" style={{ color: palette.inverseTextMuted }}>
              {`${rows.length} nearby`}
            </AppText>
          </View>

          <View style={{ gap: spacing[2] }} accessibilityRole="radiogroup">
            {rows.map((row) => {
              const isSelected = row.dish.id === selected.dish.id;
              const meta = [
                row.walkMinutes ? `${row.walkMinutes} min walk` : undefined,
                row.openTag,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <Pressable
                  key={row.dish.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isSelected, selected: isSelected }}
                  accessibilityLabel={[row.stallName, row.place, meta, row.price]
                    .filter(Boolean)
                    .join(", ")}
                  onPress={() => onSelect(row.dish.id)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    backgroundColor: palette.inverseSurfaceFaint,
                    borderColor: isSelected ? palette.orange : palette.inverseSurfaceSoft,
                    borderRadius: radii.lg,
                    borderWidth: isSelected ? 2 : 1,
                    flexDirection: "row",
                    gap: spacing[3],
                    minHeight: 64,
                    opacity: pressed ? 0.85 : 1,
                    padding: spacing[3],
                  })}
                >
                  <StallLogoMark
                    logoUrl={row.logoUrl}
                    name={row.stallName}
                    size={44}
                    borderWidth={2}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText
                      variant="bodyBold"
                      numberOfLines={1}
                      style={{ color: palette.textOnDark }}
                    >
                      {row.stallName}
                    </AppText>
                    {row.place ? (
                      <AppText
                        variant="bodySmall"
                        numberOfLines={1}
                        style={{ color: palette.inverseTextSecondary }}
                      >
                        {row.place}
                      </AppText>
                    ) : null}
                    {meta ? (
                      <AppText
                        variant="bodySmall"
                        numberOfLines={1}
                        style={{ color: palette.inverseTextMuted }}
                      >
                        {meta}
                      </AppText>
                    ) : null}
                  </View>
                  <AppText variant="price" style={{ color: palette.textOnDark }}>
                    {row.price}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          <Button
            label={decideDirectionsLabel(selected.walkMinutes)}
            labelColor={palette.white}
            onPress={onDirections}
          />
          <Button label="Keep swiping" variant="secondary" onPress={onClose} />
          <Pressable
            accessibilityRole="link"
            onPress={onSeeMenu}
            style={{ alignItems: "center", minHeight: 44, justifyContent: "center" }}
          >
            <AppText
              variant="bodyBold"
              style={{ color: palette.textOnDark, textDecorationLine: "underline" }}
            >
              {`See ${selected.stallName}'s menu`}
            </AppText>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
