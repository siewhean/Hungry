import { useCallback, useEffect, type MutableRefObject } from "react";
import { Pressable, StyleSheet, View, ScrollView } from "react-native";
import { Video } from "@/components/ui/appSymbolIcons";
import * as ImagePicker from "expo-image-picker";

import { useHungryTheme } from "@/theme";
import { componentRadii } from "@/theme/tokens";
import { useUIStore } from "@/store/useUIStore";
import { AccessibleImage, AppSymbol, AppText } from "../ui";
import { reportError } from "@/lib/monitoring/reportError";
import { askMediaSource, captureWithCamera } from "@/lib/permissions/mediaSource";

interface MediaPickerProps {
  photos: string[];
  videoUri?: string;
  maxPhotos?: number;
  onAddPhoto: (uri: string) => void;
  onRemovePhoto: (uri: string) => void;
  /** Omit to hide the reel slot. */
  onSetVideo?: (uri?: string) => void;
  /** Section heading; defaults to "Photos" (or "Photos & Reels"). */
  title?: string;
  /** Compact header styling when embedded inside a grouped composer card. */
  embedded?: boolean;
  /** Marks the first photo as the Food Portfolio cover and allows picking another. */
  showCoverBadge?: boolean;
  /** Promotes a chosen photo to index 0 as the Food Portfolio cover. */
  onSelectCoverPhoto?: (uri: string) => void;
  /** Exposes a trigger so sibling controls can open the photo picker directly. */
  triggerRef?: MutableRefObject<(() => void) | null>;
}

export function MediaPicker({
  photos,
  videoUri,
  maxPhotos = 5,
  onAddPhoto,
  onRemovePhoto,
  onSetVideo,
  title,
  embedded = false,
  showCoverBadge = false,
  onSelectCoverPhoto,
  triggerRef,
}: MediaPickerProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const showToast = useUIStore((state) => state.showToast);

  const pickMedia = useCallback(
    async (type: "image" | "video") => {
      const remainingPhotos = Math.max(0, maxPhotos - photos.length);
      if (type === "image" && remainingPhotos === 0) return;

      if (type === "image") {
        const source = await askMediaSource();
        if (!source) return;
        if (source === "camera") {
          const capture = await captureWithCamera({ mediaTypes: ["images"], quality: 0.8 });
          if (capture.status === "denied") {
            showToast({
              message: "Camera permission is required to take a photo.",
              tone: "warning",
            });
          } else if (capture.status === "ok" && capture.assets[0]?.uri) {
            onAddPhoto(capture.assets[0].uri);
          }
          return;
        }
      }

      // The system photo picker needs no library permission; it only returns what is picked.
      // Photos are picked several at a time (no editor round trip per photo);
      // a reel is still one clip with the trim editor.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: type === "image" ? ["images"] : ["videos"],
        allowsEditing: type === "video",
        allowsMultipleSelection: type === "image",
        selectionLimit: type === "image" ? remainingPhotos : 1,
        orderedSelection: true,
        quality: 0.8,
        videoMaxDuration: 60,
      });

      if (result.canceled || !result.assets?.length) return;

      if (type === "video") {
        onSetVideo?.(result.assets[0]?.uri);
        return;
      }
      const pickedUris = result.assets
        .map((asset) => asset.uri)
        .filter((uri, index, uris) => uri && !photos.includes(uri) && uris.indexOf(uri) === index)
        .slice(0, remainingPhotos);
      pickedUris.forEach(onAddPhoto);
      if (pickedUris.length < result.assets.length) {
        showToast({
          message: `Up to ${maxPhotos} photos, each added once.`,
          tone: "info",
        });
      }
    },
    [maxPhotos, onAddPhoto, onSetVideo, photos, showToast],
  );

  const handlePickMedia = useCallback(
    async (type: "image" | "video") => {
      try {
        await pickMedia(type);
      } catch (error) {
        // A picker that cannot open must say so, not do nothing.
        reportError(error, { screen: "MediaPicker", action: `pick_${type}` });
        showToast({ message: "Couldn't open your photos. Try again.", tone: "error" });
      }
    },
    [pickMedia, showToast],
  );

  useEffect(() => {
    if (!triggerRef) return;
    triggerRef.current = () => {
      void handlePickMedia("image");
    };
    return () => {
      triggerRef.current = null;
    };
  }, [handlePickMedia, triggerRef]);

  const tileRadius = radii.lg;

  return (
    <View style={{ gap: embedded ? spacing[3] : spacing[4] }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <AppText
          variant={embedded ? "bodySmallBold" : "h3"}
          tone={embedded ? "secondary" : "default"}
        >
          {title ?? (onSetVideo ? "Photos & Reels" : "Photos")}
        </AppText>
        <AppText variant="micro" tone="muted">
          {photos.length}/{maxPhotos} photos
        </AppText>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: spacing[2.5] }}
      >
        {/* Video/Reel Slot */}
        {!onSetVideo ? null : videoUri ? (
          <View style={styles.mediaContainer}>
            <AccessibleImage
              source={{ uri: videoUri }}
              accessibilityLabel="Selected review reel"
              style={[
                styles.media,
                {
                  backgroundColor: palette.mediaBackdrop,
                  borderRadius: tileRadius,
                },
              ]}
              contentFit="cover"
            />
            <View style={[styles.badge, { backgroundColor: palette.mediaScrim }]}>
              <AppSymbol name="video.fill" fallback={Video} size={12} color={palette.white} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove reel"
              onPress={() => onSetVideo?.(undefined)}
              style={[
                styles.actionBtn,
                styles.removeAction,
                { backgroundColor: palette.mediaScrim },
              ]}
            >
              <AppSymbol name="close" size={16} color={palette.white} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a reel"
            onPress={() => handlePickMedia("video")}
            style={({ pressed }) => [
              styles.pickerBtn,
              {
                borderColor: palette.border,
                backgroundColor: palette.bgSoft,
                borderRadius: tileRadius,
                borderCurve: "continuous",
                opacity: pressed ? 0.8 : 1,
              },
            ]}
          >
            <AppSymbol name="video" fallback={Video} size={22} color={palette.accentText} />
            <AppText variant="micro" style={{ color: palette.accentText }}>
              Add Reel
            </AppText>
          </Pressable>
        )}

        {/* Photos */}
        {photos.map((uri, index) => (
          <View key={uri} style={styles.mediaContainer}>
            <AccessibleImage
              source={{ uri }}
              accessibilityLabel={`Review photo ${index + 1} of ${photos.length}`}
              style={[
                styles.media,
                {
                  backgroundColor: palette.mediaBackdrop,
                  borderRadius: tileRadius,
                },
              ]}
              contentFit="cover"
            />
            {showCoverBadge && index === 0 ? (
              <View style={[styles.coverBadge, { backgroundColor: palette.mediaScrim }]}>
                <AppText variant="micro" style={{ color: palette.white, fontWeight: "700" }}>
                  Portfolio cover
                </AppText>
              </View>
            ) : showCoverBadge && onSelectCoverPhoto ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Set photo ${index + 1} as portfolio cover`}
                onPress={() => onSelectCoverPhoto(uri)}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.coverBadge,
                  {
                    backgroundColor: palette.mediaScrim,
                    opacity: pressed ? 0.78 : 1,
                  },
                ]}
              >
                <AppText variant="micro" style={{ color: palette.white, fontWeight: "600" }}>
                  Set cover
                </AppText>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove photo ${index + 1}`}
              onPress={() => onRemovePhoto(uri)}
              style={[
                styles.actionBtn,
                styles.removeAction,
                { backgroundColor: palette.mediaScrim },
              ]}
            >
              <AppSymbol name="close" size={16} color={palette.white} />
            </Pressable>
          </View>
        ))}

        {photos.length < maxPhotos && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add a photo, ${photos.length} of ${maxPhotos} added`}
            onPress={() => handlePickMedia("image")}
            style={({ pressed }) => [
              styles.pickerBtn,
              {
                borderColor: palette.border,
                backgroundColor: palette.bgSoft,
                borderRadius: tileRadius,
                borderCurve: "continuous",
                opacity: pressed ? 0.78 : 1,
              },
            ]}
          >
            <View
              style={[
                styles.cameraBadge,
                { backgroundColor: palette.surface, borderRadius: radii.pill },
              ]}
            >
              <AppSymbol name="camera" size={20} color={palette.accentText} />
            </View>
            <AppText variant="micro" tone="secondary" style={{ fontWeight: "700" }}>
              Add photo
            </AppText>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  mediaContainer: {
    width: 104,
    height: 124,
    position: "relative",
  },
  media: {
    width: "100%",
    height: "100%",
  },
  pickerBtn: {
    width: 104,
    height: 124,
    borderRadius: componentRadii.card,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  cameraBadge: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 8,
    left: 8,
    padding: 4,
    borderRadius: 4,
  },
  coverBadge: {
    position: "absolute",
    bottom: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  // 44pt touch targets.
  actionBtn: {
    position: "absolute",
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  removeAction: {
    top: 2,
    right: 2,
  },
});
