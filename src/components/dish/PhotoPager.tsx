import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import { AccessibleImage, AppText } from "../ui";
import { CloseSymbol } from "./dishSymbols";

interface PhotoPagerProps {
  photos: readonly string[];
  /** Optional per-photo source attribution labels (e.g. `"Photo by Mei Ling"`), aligned with `photos`. */
  attributions?: readonly (string | undefined)[];
  width: number;
  height: number;
  /** Names the photos for screen readers, e.g. "Kopi Stall". */
  subject: string;
  /** Distance of the "2 / 5" count from the bottom edge, to clear any overlay. */
  countBottomOffset?: number;
  /** Placeholder blurhash for the first photo. */
  blurhash?: string;
  /** Drawn over the pager (gradients, overlays) without taking touches. */
  children?: ReactNode;
  /** Runs when a tap opens the full-screen viewer, with the photo's position from 0. */
  onViewerOpen?: (position: number) => void;
  /** Fires when the leading inline image is displayed. */
  onLeadImageDisplay?: () => void;
  /** Shown when no photo is left: none were given, or every one failed to load. */
  fallback?: ReactNode;
  /** Automatically advances photos on a calm interval (paused while dragging or viewing full screen). */
  autoScroll?: boolean;
  /** Interval between auto-scrolled photos in milliseconds. */
  autoScrollIntervalMs?: number;
}

function pageIndex(event: NativeSyntheticEvent<NativeScrollEvent>, width: number) {
  return Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1));
}

/** The page to show when the photo list changed under the pager: never past the last photo. */
export function clampPhotoIndex(index: number, count: number) {
  return Math.max(0, Math.min(index, count - 1));
}

/**
 * A swipeable photo pager with a count; a tap opens the photos full screen. A single
 * photo shows no count and a tap still opens it.
 */
export function PhotoPager({
  photos,
  attributions,
  width,
  height,
  subject,
  countBottomOffset,
  blurhash,
  children,
  onViewerOpen,
  onLeadImageDisplay,
  fallback,
  autoScroll = false,
  autoScrollIntervalMs = 4000,
}: PhotoPagerProps) {
  const reduceMotion = useReduceMotion();
  const { palette, radii, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [storedIndex, setIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // Photos that failed to load (a dead link, a bad connection) are dropped, not left as a blank page.
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const inlineScrollRef = useRef<ScrollView>(null);
  const isDraggingRef = useRef(false);
  const viewerScrollRef = useRef<ScrollView>(null);
  const initialViewerIndexRef = useRef(0);
  const lastClosedAtRef = useRef(0);
  const closeViewer = () => {
    lastClosedAtRef.current = Date.now();
    setViewerIndex(null);
  };
  const entries = photos
    .map((url, idx) => ({ url, attribution: attributions?.[idx]?.trim() || undefined }))
    .filter((entry) => entry.url.trim().length > 0 && !failedUrls.has(entry.url));
  const dropFailedPhoto = (url: string) =>
    setFailedUrls((current) => (current.has(url) ? current : new Set(current).add(url)));
  const count = entries.length;
  // Photos can shrink after a swipe (a blocked author's photos drop out): no "4 / 3".
  const index = count > 0 ? clampPhotoIndex(storedIndex, count) : 0;

  useEffect(() => {
    if (!autoScroll || count <= 1 || viewerIndex !== null || reduceMotion || width <= 0) {
      return undefined;
    }
    const timer = setInterval(() => {
      if (isDraggingRef.current) return;
      setIndex((current) => {
        const next = (clampPhotoIndex(current, count) + 1) % count;
        inlineScrollRef.current?.scrollTo({ x: next * width, animated: true });
        return next;
      });
    }, autoScrollIntervalMs);
    return () => clearInterval(timer);
  }, [autoScroll, autoScrollIntervalMs, count, reduceMotion, viewerIndex, width]);

  if (count === 0) return <>{fallback ?? null}</>;
  const activeAttribution = entries[index]?.attribution;
  const activeViewerAttribution =
    viewerIndex !== null ? entries[clampPhotoIndex(viewerIndex, count)]?.attribution : undefined;

  return (
    // The tint shows while a photo loads, instead of a white block.
    <View style={{ backgroundColor: palette.surfaceRaised, height, width }}>
      <ScrollView
        ref={inlineScrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScrollBeginDrag={() => {
          isDraggingRef.current = true;
        }}
        onScrollEndDrag={() => {
          isDraggingRef.current = false;
        }}
        onMomentumScrollEnd={(event) => setIndex(pageIndex(event, width))}
        scrollEnabled={count > 1}
      >
        {entries.map(({ url }, position) => (
          <Pressable
            key={`${url}-${position}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Photo ${position + 1} of ${count}, ${subject}`}
            accessibilityHint="Opens the photo full screen"
            onPress={() => {
              if (Date.now() - lastClosedAtRef.current < 300) return;
              initialViewerIndexRef.current = position;
              setViewerIndex(position);
              onViewerOpen?.(position);
            }}
            style={{ height, width }}
          >
            <AccessibleImage
              source={{ uri: url }}
              contentFit="cover"
              style={{ height, width }}
              placeholder={position === 0 ? blurhash : undefined}
              accessibilityLabel={`${subject} photo ${position + 1}`}
              onDisplay={position === 0 ? onLeadImageDisplay : undefined}
              onError={() => dropFailedPhoto(url)}
            />
          </Pressable>
        ))}
      </ScrollView>
      <View
        pointerEvents="none"
        style={{ bottom: 0, left: 0, position: "absolute", right: 0, top: 0 }}
      >
        {children}
      </View>
      {activeAttribution ? (
        <View
          accessible
          accessibilityLabel={activeAttribution}
          pointerEvents="none"
          testID="dish-hero-photo-attribution"
          style={{
            backgroundColor: palette.detailImageBadgeSurface,
            borderRadius: radii.pill,
            bottom: countBottomOffset ?? spacing[3],
            left: spacing[3],
            maxWidth: width * 0.65,
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1],
            position: "absolute",
          }}
        >
          <AppText variant="micro" numberOfLines={1} style={{ color: palette.white }}>
            {activeAttribution}
          </AppText>
        </View>
      ) : null}
      {count > 1 ? (
        <View
          accessible
          accessibilityLabel={`Photo ${index + 1} of ${count}`}
          pointerEvents="none"
          style={{
            backgroundColor: palette.detailImageBadgeSurface,
            borderRadius: radii.pill,
            bottom: countBottomOffset ?? spacing[3],
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[1],
            position: "absolute",
            right: spacing[3],
          }}
        >
          <AppText variant="micro" style={{ color: palette.white }}>
            {index + 1} / {count}
          </AppText>
        </View>
      ) : null}

      {viewerIndex !== null ? (
        <Modal
          visible
          animationType="fade"
          transparent={false}
          statusBarTranslucent
          onRequestClose={closeViewer}
          onShow={() =>
            viewerScrollRef.current?.scrollTo({
              x: initialViewerIndexRef.current * windowWidth,
              animated: false,
            })
          }
        >
          <View style={{ backgroundColor: palette.navy, flex: 1 }}>
            <ScrollView
              ref={viewerScrollRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => {
                const next = pageIndex(event, windowWidth);
                setViewerIndex((current) => (current === null ? null : next));
              }}
            >
              {entries.map(({ url }, position) => (
                <AccessibleImage
                  key={`${url}-viewer-${position}`}
                  source={{ uri: url }}
                  contentFit="contain"
                  style={{ height: windowHeight, width: windowWidth }}
                  accessibilityLabel={`Photo ${position + 1} of ${count}, ${subject}`}
                  onError={() => dropFailedPhoto(url)}
                />
              ))}
            </ScrollView>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photos"
              onPress={closeViewer}
              style={{
                alignItems: "center",
                backgroundColor: palette.detailImageBadgeSurface,
                borderRadius: radii.pill,
                height: 44,
                justifyContent: "center",
                position: "absolute",
                right: spacing[4],
                top: insets.top + spacing[2],
                width: 44,
              }}
            >
              <CloseSymbol color={palette.white} size={22} />
            </Pressable>
            {activeViewerAttribution || count > 1 ? (
              <View
                pointerEvents="none"
                style={{
                  alignItems: "center",
                  alignSelf: "center",
                  bottom: insets.bottom + spacing[4],
                  gap: spacing[1],
                  position: "absolute",
                }}
              >
                {activeViewerAttribution ? (
                  <AppText variant="micro" style={{ color: palette.white }}>
                    {activeViewerAttribution}
                  </AppText>
                ) : null}
                {count > 1 ? (
                  <AppText variant="bodySmall" style={{ color: palette.white }}>
                    {clampPhotoIndex(viewerIndex, count) + 1} / {count}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
        </Modal>
      ) : null}
    </View>
  );
}
