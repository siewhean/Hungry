import { useState, type ComponentType } from "react";
import { Platform, StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText } from "@/components/ui/AppText";
import { useHungryTheme } from "@/theme";
import { FloatingBackButton } from "./FloatingBackButton";

const OptionalBlurView = (() => {
  if (Platform.OS !== "ios") return undefined;
  try {
    return (require("expo-blur") as typeof import("expo-blur")).BlurView;
  } catch {
    return undefined;
  }
})();

type Props = {
  /** The page's vertical scroll offset (the same value DetailHeroFade reads), written on the UI thread. */
  scrollY: SharedValue<number>;
  /** Height of the hero photo: the bar fades in between 60% and 100% of it. */
  heroHeight: number;
  /** The stall or dish name shown in the bar once the page's own title has scrolled away. */
  title: string;
  onBack: () => void;
  /** Share in the opposite corner; left out when the page has no share. */
  onShare?: () => void;
  shareLabel?: string;
  shareIcon?: ComponentType<{ color?: string; size?: number }>;
  /** Optional overflow ("More") action button beside Share (Apple Maps Liquid Glass top bar). */
  onMore?: () => void;
  moreLabel?: string;
  moreIcon?: ComponentType<{ color?: string; size?: number }>;
  /** Replaces the default back arrow (the dish page draws the system chevron). */
  backIcon?: ComponentType<{ color?: string; size?: number }>;
  /** Test id of the wrapper that holds the buttons and the bar. */
  chromeTestID?: string;
  /** Test id of the bar itself. */
  testID?: string;
};

/** Room the bar leaves below the safe area for the 44pt buttons and their margin. */
const BAR_CONTENT_HEIGHT = 60;

/**
 * The only chrome on dish and stall pages. Over the photo it is two round buttons; once the
 * photo has faded, a surface bar with a hairline and the name fades in behind them, so the
 * page always has a title and content never runs under bare buttons.
 *
 * Back comes first in the tree so screen readers reach it first. The name in the bar is
 * hidden from screen readers while the page's own heading is on screen, and read as a
 * heading once the bar is showing.
 */
export function DetailCollapsingHeader({
  scrollY,
  heroHeight,
  title,
  onBack,
  onShare,
  shareLabel = "Share",
  shareIcon,
  onMore,
  moreLabel = "More options",
  moreIcon,
  backIcon,
  chromeTestID = "detail-top-chrome",
  testID = "detail-collapsing-header",
}: Props) {
  const { colorScheme, palette, reducedTransparency, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const start = Math.max(1, heroHeight * 0.6);
  const end = Math.max(start + 1, heroHeight);
  // The bar fades in and the buttons' round chips fade out on the same curve, on the UI thread.
  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, start, end], [0, 0, 1], Extrapolation.CLAMP),
  }));
  const chipStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, start, end], [1, 1, 0], Extrapolation.CLAMP),
  }));

  // React state changes once, when the bar becomes visible (screen readers need it): never per
  // scroll event.
  const [collapsed, setCollapsed] = useState(false);
  useAnimatedReaction(
    () => scrollY.value >= (start + end) / 2,
    (isCollapsed, previous) => {
      if (isCollapsed !== previous) runOnJS(setCollapsed)(isCollapsed);
    },
    [start, end],
  );

  const height = insets.top + BAR_CONTENT_HEIGHT;
  // Buttons are 44pt wide at spacing[4]: keep the name clear of both.
  const sideInset = spacing[4] + 44 + (onMore && onShare ? 44 + spacing[2] : 0) + spacing[2];

  return (
    <View
      pointerEvents="box-none"
      testID={chromeTestID}
      style={{ elevation: 10, height, left: 0, position: "absolute", right: 0, top: 0, zIndex: 10 }}
    >
      <View
        pointerEvents="box-none"
        style={{ ...StyleSheet.absoluteFill, elevation: 12, zIndex: 2 }}
      >
        <FloatingBackButton onPress={onBack} icon={backIcon} chipStyle={chipStyle} />
        {onShare ? (
          <FloatingBackButton
            accessibilityLabel={shareLabel}
            icon={shareIcon}
            chipStyle={chipStyle}
            onPress={onShare}
            side="right"
            rightOffset={onMore ? spacing[4] + 44 + spacing[2] : undefined}
          />
        ) : null}
        {onMore ? (
          <FloatingBackButton
            accessibilityLabel={moreLabel}
            icon={moreIcon}
            chipStyle={chipStyle}
            onPress={onMore}
            side="right"
          />
        ) : null}
      </View>
      <Animated.View
        pointerEvents="none"
        testID={testID}
        style={[
          {
            ...StyleSheet.absoluteFill,
            backgroundColor:
              OptionalBlurView && !reducedTransparency
                ? palette.detailHeaderSurface
                : palette.glassFallbackBg,
            borderBottomColor: palette.detailHeaderBorder,
            borderBottomWidth: StyleSheet.hairlineWidth,
            justifyContent: "flex-end",
            overflow: "hidden",
          },
          barStyle,
        ]}
      >
        {OptionalBlurView && !reducedTransparency ? (
          <OptionalBlurView
            intensity={42}
            tint={colorScheme === "dark" ? "dark" : "light"}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View
          style={{
            alignItems: "center",
            height: BAR_CONTENT_HEIGHT,
            justifyContent: "center",
            paddingHorizontal: sideInset,
          }}
        >
          <AppText
            variant="bodyBold"
            numberOfLines={1}
            accessibilityRole="header"
            aria-hidden={!collapsed}
            accessibilityElementsHidden={!collapsed}
            importantForAccessibility={collapsed ? "yes" : "no-hide-descendants"}
            style={{ textAlign: "center" }}
          >
            {title}
          </AppText>
        </View>
      </Animated.View>
    </View>
  );
}
