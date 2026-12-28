import { useState } from "react";
import { Pressable, View } from "react-native";
import { FolderHeart } from "@/components/ui/appSymbolIcons";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { AppText } from "@/components/ui/AppText";
import { tapHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "@/components/ui/AppSymbol";

type AlbumProps = {
  name: string;
  itemCount: number;
  /** Photos of its dishes: four or more show as a grid of four, fewer show the first one. */
  coverPhotos: readonly string[];
  width: number;
  /** Who made it, on a list that is not yours. */
  owner?: string;
  /** How many of its dishes and stalls you have tried, on a list with progress. */
  progress?: { tried: number; total: number };
  onPress: () => void;
};

export function collectionCountLabel(count: number): string {
  return count === 1 ? "1 saved" : `${count} saved`;
}

/**
 * A list as a tile, two across on the Saved page: a photo mosaic cover, its name, who made it when
 * that is not you, and its size or how far through it you are.
 */
export function CollectionAlbumCard({
  name,
  itemCount,
  coverPhotos,
  width,
  owner,
  progress,
  onPress,
}: AlbumProps) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  // A photo that cannot load makes way, so the cover never has a blank quarter.
  const [failed, setFailed] = useState<readonly string[]>([]);
  const photos = coverPhotos.filter((uri) => !failed.includes(uri)).slice(0, 4);
  const cell = photos.length >= 4 ? width / 2 : width;
  const size = progress
    ? `${progress.tried} of ${progress.total} tried`
    : owner === undefined
      ? collectionCountLabel(itemCount)
      : `${itemCount} ${itemCount === 1 ? "place" : "places"}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open list ${name}${owner ? ` by ${owner}` : ""}, ${size}`}
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      style={({ pressed }) => ({
        gap: spacing[1.5],
        transform: [{ scale: pressed ? 0.97 : 1 }],
        width,
      })}
    >
      <View
        style={{
          backgroundColor: palette.orangeLight,
          borderRadius: componentRadii.card,
          flexDirection: "row",
          flexWrap: "wrap",
          height: width,
          overflow: "hidden",
          width,
        }}
      >
        {photos.length === 0 ? (
          <View style={{ alignItems: "center", flex: 1, justifyContent: "center" }}>
            <AppSymbol name="folder" fallback={FolderHeart} size={36} color={palette.orange} />
          </View>
        ) : (
          (photos.length >= 4 ? photos : photos.slice(0, 1)).map((uri, index) => (
            <AccessibleImage
              // Two dishes can share a photo.
              key={`${index}:${uri}`}
              source={{ uri }}
              decorative
              contentFit="cover"
              onError={() => setFailed((current) => [...current, uri])}
              style={{ height: cell, width: cell }}
            />
          ))
        )}
      </View>
      <AppText variant="bodyBold" numberOfLines={1}>
        {name}
      </AppText>
      {/* A long name shortens; the size is always whole. */}
      <View style={{ flexDirection: "row" }}>
        {owner ? (
          <AppText variant="micro" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {owner}
          </AppText>
        ) : null}
        <AppText variant="micro" tone="muted" numberOfLines={1} style={{ flexShrink: 0 }}>
          {owner ? `\u00a0· ${size}` : size}
        </AppText>
      </View>
      {progress ? (
        <View
          style={{
            backgroundColor: palette.pillFill,
            borderRadius: 2,
            height: 4,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              backgroundColor: palette.success,
              height: 4,
              width: `${progress.total > 0 ? (100 * progress.tried) / progress.total : 0}%`,
            }}
          />
        </View>
      ) : null}
    </Pressable>
  );
}

/** The dashed tile that opens the grid: starts a new list, or finds one to follow. */
export function NewCollectionTile({
  width,
  label = "New list",
  hint = "Group dishes your way",
  icon = "add",
  disabled = false,
  onPress,
}: {
  width: number;
  label?: string;
  hint?: string;
  icon?: "add" | "search";
  disabled?: boolean;
  onPress: () => void;
}) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      style={({ pressed }) => ({
        gap: spacing[1.5],
        transform: [{ scale: pressed ? 0.97 : 1 }],
        width,
      })}
    >
      <View
        style={{
          alignItems: "center",
          borderColor: palette.orange,
          borderRadius: componentRadii.card,
          borderStyle: "dashed",
          borderWidth: 1.5,
          gap: spacing[2],
          height: width,
          justifyContent: "center",
          width,
        }}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.orange,
            borderRadius: 999,
            height: 44,
            justifyContent: "center",
            width: 44,
          }}
        >
          <AppSymbol name={icon} size={22} color={palette.textOnOrange} />
        </View>
      </View>
      <AppText variant="bodyBold" numberOfLines={1}>
        {label}
      </AppText>
      <AppText variant="micro" tone="muted">
        {hint}
      </AppText>
    </Pressable>
  );
}
