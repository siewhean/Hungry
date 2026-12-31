import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown, FadeOut, FadeOutUp } from "react-native-reanimated";
import { CircleCheck, WifiOff } from "@/components/ui/appSymbolIcons";

import { AppText } from "@/components/ui/AppText";
import { isNetworkOffline } from "@/lib/network/connectivity";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { colors } from "@/theme/tokens";

export const CONNECTIVITY_POLL_INTERVAL_MS = 4000;
export const BACK_ONLINE_TOAST_MS = 2500;

/**
 * Non-blocking top connectivity banner/toast:
 * - While offline: stays visible at the top showing reconnecting status, and polls
 *   NetInfo continuously so recovery is detected without forcing the user to leave
 *   or refresh the current screen.
 * - On offline -> online transition: briefly shows "Back online", then hides without
 *   resetting or reloading the screen underneath.
 */
export function ConnectivityToastHost() {
  const isOffline = useUIStore((state) => state.isOffline);
  const setOffline = useUIStore((state) => state.setOffline);
  const { colorScheme, motion, palette, radii, shadows, spacing, zIndex, reducedMotion } =
    useHungryTheme();
  const insets = useSafeAreaInsets();
  const wasOfflineRef = useRef(isOffline);
  const [showBackOnline, setShowBackOnline] = useState(false);

  useEffect(() => {
    const wasOffline = wasOfflineRef.current;
    wasOfflineRef.current = isOffline;
    if (!wasOffline || isOffline) {
      if (isOffline) setShowBackOnline(false);
      return undefined;
    }
    setShowBackOnline(true);
    const timer = setTimeout(() => setShowBackOnline(false), BACK_ONLINE_TOAST_MS);
    return () => clearTimeout(timer);
  }, [isOffline]);

  useEffect(() => {
    if (!isOffline) return undefined;
    let active = true;
    const poll = () => {
      void NetInfo.fetch()
        .then((state) => {
          if (!active) return;
          const offline = isNetworkOffline(state);
          if (!offline) setOffline(false);
        })
        .catch(() => undefined);
    };
    const interval = setInterval(poll, CONNECTIVITY_POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isOffline, setOffline]);

  if (!isOffline && !showBackOnline) return null;

  const invertedPalette = colorScheme === "light" ? colors.dark : colors.light;
  const label = isOffline ? "No internet connection · Reconnecting..." : "Back online";
  const accentColor = isOffline ? invertedPalette.warningText : invertedPalette.statusFast;
  const Icon = isOffline ? WifiOff : CircleCheck;

  return (
    <View
      pointerEvents="none"
      testID={isOffline ? "connectivity-offline-toast" : "connectivity-online-toast"}
      accessibilityLiveRegion="polite"
      style={[
        styles.wrapper,
        {
          top: insets.top + spacing[2],
          zIndex: zIndex.toast + 1,
        },
      ]}
    >
      <Animated.View
        entering={
          reducedMotion ? FadeIn.duration(motion.toastExit) : FadeInDown.duration(motion.toast)
        }
        exiting={
          reducedMotion ? FadeOut.duration(motion.toastExit) : FadeOutUp.duration(motion.toastExit)
        }
        style={[
          shadows.card,
          {
            alignItems: "center",
            backgroundColor: palette.text,
            borderRadius: radii.pill,
            flexDirection: "row",
            gap: spacing[2],
            maxWidth: "92%",
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[2],
          },
        ]}
      >
        <Icon size={16} color={accentColor} />
        <AppText variant="bodySmallBold" numberOfLines={1} style={{ color: palette.bg }}>
          {label}
        </AppText>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: "center",
    left: 0,
    position: "absolute",
    right: 0,
  },
});
