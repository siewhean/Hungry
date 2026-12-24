import { useCallback, useMemo } from "react";
import { AppState, Pressable, View } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppSymbol, AppText, GlassSurface } from "@/components/ui";
import { getActivityUnreadCount, selectActivitySourceUpdates } from "@/features/home/activity";
import { preloadRoute } from "@/features/navigation/prefetch";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { getServiceProvider } from "@/lib/services/serviceProvider";
import { useActivityStore } from "@/store/useActivityStore";
import { useHungryTheme } from "@/theme";

/** The bell reuses an activity list read this recently (the inbox always reads afresh). */
const BELL_REFRESH_MS = 30_000;

/**
 * The Activity bell for your own Profile header: who followed, liked or commented. With Home
 * on Discover the social feed's bell is hidden, so the Food Portfolio puts it here. The count
 * is read from the server when Profile is shown and when the app comes back to the front.
 */
export function ActivityBellButton({
  viewerId,
  size,
  glass = false,
}: {
  viewerId: string;
  size: number;
  glass?: boolean;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colorScheme, palette, radii } = useHungryTheme();
  const mode = getServiceProvider().mode;
  const readActivityIds = useActivityStore((state) => state.readActivityIds);
  const activityUpdates = useActivityStore((state) => state.activityUpdates);
  const dbActivityEvents = useActivityStore((state) => state.dbActivityEvents);
  const fetchActivityEvents = useActivityStore((state) => state.fetchActivityEvents);
  const unread = useMemo(
    () =>
      getActivityUnreadCount(
        readActivityIds,
        selectActivitySourceUpdates(mode, dbActivityEvents, activityUpdates),
        viewerId,
      ),
    [readActivityIds, activityUpdates, dbActivityEvents, viewerId, mode],
  );
  // A/B test activity_bell_badge_v1: a count (control) or a plain dot. Only diners with something
  // unread see a badge, so only they are exposed.
  const showDot = useExperimentVariant("activity_bell_badge_v1", { enabled: unread > 0 }) === "dot";

  useFocusEffect(
    useCallback(() => {
      if (mode === "mock") return undefined;
      void fetchActivityEvents({ maxAgeMs: BELL_REFRESH_MS });
      const subscription = AppState.addEventListener("change", (nextState) => {
        if (nextState === "active") void fetchActivityEvents({ maxAgeMs: BELL_REFRESH_MS });
      });
      return () => subscription.remove();
    }, [fetchActivityEvents, mode]),
  );

  const bellIcon = (
    <AppSymbol name="notifications" size={22} weight="regular" color={palette.text} />
  );

  return (
    <Pressable
      testID="profile-activity-bell"
      accessibilityRole="button"
      accessibilityLabel={unread > 0 ? `Activity, ${unread} unread` : "Activity"}
      accessibilityHint="Opens who followed, liked or commented on your posts"
      onPressIn={() => preloadRoute(navigation, "ActivityInbox")}
      onPress={() => {
        trackAnalyticsEvent("profile_item_opened", {
          kind: "activity_bell",
          source: "profile_header",
          unread_count: unread,
        });
        navigation.navigate("ActivityInbox");
      }}
      hitSlop={2}
      style={{
        alignItems: "center",
        height: size,
        justifyContent: "center",
        overflow: "visible",
        width: size,
      }}
    >
      {glass ? (
        <GlassSurface
          variant="regular"
          borderRadius={radii.pill}
          style={{ alignItems: "center", height: size, justifyContent: "center", width: size }}
        >
          {bellIcon}
        </GlassSurface>
      ) : (
        bellIcon
      )}
      {unread > 0 && showDot ? (
        <View
          testID="profile-activity-dot"
          style={{
            backgroundColor: colorScheme === "dark" ? palette.orange : palette.accentText,
            borderColor: palette.bg,
            borderRadius: radii.pill,
            borderWidth: 2,
            height: 12,
            position: "absolute",
            right: -1,
            top: -1,
            width: 12,
            zIndex: 2,
          }}
        />
      ) : unread > 0 ? (
        <View
          testID="profile-activity-badge"
          style={{
            alignItems: "center",
            backgroundColor: colorScheme === "dark" ? palette.orange : palette.accentText,
            borderColor: palette.bg,
            borderRadius: radii.pill,
            borderWidth: 2,
            height: 20,
            justifyContent: "center",
            minWidth: 20,
            paddingHorizontal: 5,
            position: "absolute",
            right: -4,
            top: -4,
            zIndex: 2,
          }}
        >
          <AppText
            variant="micro"
            style={{ color: palette.textOnOrange, fontSize: 11, fontWeight: "700", lineHeight: 14 }}
          >
            {unread > 9 ? "9+" : unread}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}
