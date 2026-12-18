import { useRef, useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { SafeAreaView } from "react-native-safe-area-context";

import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import { AccessibleImage, AppSymbol, AppText } from "../ui";

/** How far a pinch can enlarge a photo. */
const PHOTO_MAX_ZOOM = 4;

type ReviewPhotoViewerProps = {
  /** Photos of one review. Mount the viewer to open it and unmount it on close. */
  photos: string[];
  /** Which photo to open on. */
  initialIndex?: number;
  /** Names what the photos belong to, for screen readers ("Char Kway Teow review"). */
  label: string;
  onClose: () => void;
  /** Reports a full-resolution URL that failed to load so the strip can drop that broken photo. */
  onPhotoError?: (url: string) => void;
};

/** Full-screen, swipeable view of every photo on a review. */
export function ReviewPhotoViewer({
  photos,
  initialIndex = 0,
  label,
  onClose,
  onPhotoError,
}: ReviewPhotoViewerProps) {
  const { palette, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const { width, height } = useWindowDimensions();
  const [index, setIndex] = useState(initialIndex);
  const listRef = useRef<FlatList<string> | null>(null);
  const dragY = useSharedValue(0);
  const zoomScale = useSharedValue(1);

  const dismissPan = Gesture.Pan()
    .activeOffsetY(16)
    .failOffsetX([-20, 20])
    .onUpdate((event) => {
      if (zoomScale.get() > 1.02) return;
      if (event.translationY > 0) {
        dragY.set(event.translationY);
      }
    })
    .onEnd((event) => {
      if (zoomScale.get() > 1.02) {
        dragY.set(0);
        return;
      }
      if (event.translationY > 80 || event.velocityY > 500) {
        runOnJS(onClose)();
        return;
      }
      dragY.set(reduceMotion ? 0 : withSpring(0, { damping: 20, stiffness: 260 }));
    })
    .onFinalize(() => {
      dragY.set(reduceMotion ? 0 : withSpring(0, { damping: 20, stiffness: 260 }));
    });

  const animatedContainerStyle = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ translateY: dragY.get() }],
  }));

  return (
    <Modal
      visible
      transparent={false}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaView
          accessibilityViewIsModal
          style={{ flex: 1, backgroundColor: palette.mediaBackdrop }}
        >
          <GestureDetector gesture={dismissPan}>
            <Animated.View style={animatedContainerStyle}>
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                  paddingHorizontal: spacing[4],
                  paddingVertical: spacing[2],
                }}
              >
                <AppText
                  variant="bodySmallBold"
                  accessibilityLiveRegion="polite"
                  style={{ color: palette.white }}
                >
                  {`${Math.min(index + 1, photos.length)} of ${photos.length}`}
                </AppText>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close photos"
                  onPress={onClose}
                  style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
                >
                  <AppSymbol name="close" color={palette.white} size={24} />
                </Pressable>
              </View>
              <FlatList
                ref={listRef}
                data={photos}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                keyExtractor={(uri, photoIndex) => `${photoIndex}:${uri}`}
                initialScrollIndex={Math.min(initialIndex, Math.max(photos.length - 1, 0))}
                getItemLayout={(_data, photoIndex) => ({
                  length: width,
                  offset: width * photoIndex,
                  index: photoIndex,
                })}
                onMomentumScrollEnd={(event) =>
                  setIndex(Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1)))
                }
                renderItem={({ item, index: photoIndex }) => (
                  // Pinch to zoom: the ScrollView's own zoom (iOS). Android shows the photo fitted.
                  <ScrollView
                    testID={`review-photo-zoom-${photoIndex}`}
                    maximumZoomScale={PHOTO_MAX_ZOOM}
                    minimumZoomScale={1}
                    bouncesZoom
                    centerContent
                    scrollEventThrottle={16}
                    onScroll={(event) => {
                      zoomScale.set(event.nativeEvent.zoomScale ?? 1);
                    }}
                    showsHorizontalScrollIndicator={false}
                    showsVerticalScrollIndicator={false}
                    style={{ width, height: height * 0.8 }}
                    contentContainerStyle={{
                      alignItems: "center",
                      height: height * 0.8,
                      justifyContent: "center",
                      width,
                    }}
                  >
                    <AccessibleImage
                      source={{ uri: item }}
                      accessibilityLabel={`${label}, photo ${photoIndex + 1} of ${photos.length}`}
                      style={{ width, height: height * 0.8 }}
                      contentFit="contain"
                      onError={onPhotoError ? () => onPhotoError(item) : undefined}
                    />
                  </ScrollView>
                )}
              />
            </Animated.View>
          </GestureDetector>
        </SafeAreaView>
      </GestureHandlerRootView>
    </Modal>
  );
}
