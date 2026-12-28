import React, { useCallback, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import type {
  MaterialTopTabBarProps,
  MaterialTopTabNavigationProp,
} from "@react-navigation/material-top-tabs";
import {
  TabActions,
  useFocusEffect,
  useNavigation,
  type NavigationProp,
  type NavigationAction,
  type Router,
  type TabNavigationState,
} from "@react-navigation/native";
import { Bookmark, House, MessageSquare, User } from "@/components/ui/appSymbolIcons";
import type { SFSymbol } from "expo-symbols";
import { createNativeBottomTabNavigator } from "@react-navigation/bottom-tabs/unstable";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBottomTabItem, GlassSurface, Skeleton } from "@/components/ui";
import { HungryPlusTourOverlay } from "@/features/paywall/HungryPlusTourOverlay";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { warmReviewFeed } from "@/features/review/warmReviewFeed";
import { useAchievementsLoopEnabled, useNextStamp } from "@/features/passport/useNextStamp";
import { mainTabOrder } from "@/features/navigation/swipeIntent";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useSessionStore } from "@/store/useSessionStore";
import { scheduleIdleWork } from "@/lib/performance/scheduleIdleWork";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { useHungryTheme } from "@/theme";
import { createEdgeSwipeTabNavigator } from "./EdgeSwipeTabs";
import { NativeTabSwipeScene, type NativeTabSwipeHandoff } from "./NativeTabSwipeScene";
import type { MainTabParamList, RootStackParamList } from "./navigationTypes";
import { tabBarBottomPadding } from "./tabBarMetrics";

const Tab = createEdgeSwipeTabNavigator<MainTabParamList>();
const MAIN_TAB_WARMUP_TIMEOUT_MS = 350;
const MAIN_TAB_WARMUP_FALLBACK_DELAY_MS = 120;
const MAIN_TAB_INTENT_WARMUP_FALLBACK_DELAY_MS = 0;

type TabScreenComponent = React.ComponentType<object>;

interface TabScreenLoader {
  getCached: () => TabScreenComponent | null;
  load: () => TabScreenComponent;
}

function createTabScreenLoader(loadModule: () => TabScreenComponent): TabScreenLoader {
  let cached: TabScreenComponent | null = null;

  return {
    getCached: () => cached,
    load: () => {
      if (!cached) cached = loadModule();
      return cached;
    },
  };
}

const discoverScreenLoader = createTabScreenLoader(() => {
  const { DiscoverEntryScreen } =
    require("@/app/screens/discover/DiscoverEntryScreen") as typeof import("@/app/screens/discover/DiscoverEntryScreen");
  return DiscoverEntryScreen as TabScreenComponent;
});

const savedScreenLoader = createTabScreenLoader(() => {
  const { SavedTabScreen } =
    require("@/app/screens/profile/FavouritesScreen") as typeof import("@/app/screens/profile/FavouritesScreen");
  return SavedTabScreen as TabScreenComponent;
});

const profileScreenLoader = createTabScreenLoader(() => {
  if (FEATURE_FLAGS.release01CoreOnly) {
    const { ReleaseProfileScreen } =
      require("@/app/screens/profile/ReleaseProfileScreen") as typeof import("@/app/screens/profile/ReleaseProfileScreen");
    return ReleaseProfileScreen as TabScreenComponent;
  }
  const { ProfileStack } =
    require("@/app/screens/profile/ProfileStack") as typeof import("@/app/screens/profile/ProfileStack");
  return ProfileStack as TabScreenComponent;
});

const reviewsScreenLoader = createTabScreenLoader(() => {
  void warmReviewFeed();
  const { ReviewFeedScreen } =
    require("@/app/screens/review/ReviewFeedScreen") as typeof import("@/app/screens/review/ReviewFeedScreen");
  return function ReviewsTab() {
    return (
      <ReviewFeedScreen
        isTab
        nativeTab={Platform.OS === "ios" && FEATURE_FLAGS.nativeTabBarEnabled}
      />
    );
  };
});

const mainTabScreenLoaders = [
  discoverScreenLoader,
  ...(FEATURE_FLAGS.reviewCreationEnabled ? [reviewsScreenLoader] : []),
  profileScreenLoader,
  ...(FEATURE_FLAGS.favouritesEnabled ? [savedScreenLoader] : []),
];

const mainTabScreenLoaderByRouteName: Partial<Record<keyof MainTabParamList, TabScreenLoader>> = {
  Home: discoverScreenLoader,
  Discover: discoverScreenLoader,
  Reviews: reviewsScreenLoader,
  Saved: savedScreenLoader,
  Profile: profileScreenLoader,
};

function warmMainTabRoute(routeName?: string) {
  const loader = routeName
    ? mainTabScreenLoaderByRouteName[routeName as keyof MainTabParamList]
    : undefined;
  loader?.load();
}

function scheduleMainTabRouteWarmup(routeName?: string) {
  return scheduleIdleWork(() => warmMainTabRoute(routeName), {
    timeout: MAIN_TAB_WARMUP_TIMEOUT_MS,
    fallbackDelayMs: MAIN_TAB_INTENT_WARMUP_FALLBACK_DELAY_MS,
  });
}

function TabScreenLoadingPlaceholder() {
  const { componentSizes, palette, radii, spacing } = useHungryTheme();

  return (
    <View
      style={[
        styles.loadingPlaceholder,
        { backgroundColor: palette.bg, paddingBottom: spacing[8] },
      ]}
    >
      <View style={{ gap: spacing[5], width: "100%" }}>
        <View style={{ gap: spacing[2], paddingHorizontal: spacing[4] }}>
          <Skeleton width="46%" height={28} borderRadius={radii.sm} />
          <Skeleton width="100%" height={52} borderRadius={radii.lg} />
        </View>
        <View style={{ flexDirection: "row", gap: spacing[3], paddingHorizontal: spacing[4] }}>
          <Skeleton width={108} height={componentSizes.chip} borderRadius={radii.pill} />
          <Skeleton width={136} height={componentSizes.chip} borderRadius={radii.pill} />
        </View>
        <View style={{ gap: spacing[3], paddingHorizontal: spacing[4] }}>
          <Skeleton width="56%" height={24} borderRadius={radii.sm} />
          <View style={{ flexDirection: "row", gap: spacing[3] }}>
            <Skeleton width={156} height={150} borderRadius={radii.lg} />
            <Skeleton width={156} height={150} borderRadius={radii.lg} />
          </View>
        </View>
      </View>
    </View>
  );
}

const MAIN_TAB_ORDER = mainTabOrder({
  reviewCreationEnabled: FEATURE_FLAGS.reviewCreationEnabled,
  favouritesEnabled: FEATURE_FLAGS.favouritesEnabled,
});

function createDeferredTabScreen(loader: TabScreenLoader) {
  function DeferredTabScreen(props: object) {
    const [Component, setComponent] = useState<TabScreenComponent | null>(() => loader.getCached());

    useEffect(() => {
      if (Component) return undefined;
      let cancelled = false;
      const LoadedComponent = loader.load();
      if (!cancelled) setComponent(() => LoadedComponent);
      return () => {
        cancelled = true;
      };
    }, [Component, loader]);

    return (
      <View style={styles.tabPage}>
        {Component ? <Component {...props} /> : <TabScreenLoadingPlaceholder />}
      </View>
    );
  }

  DeferredTabScreen.displayName = "DeferredTabScreen";
  return DeferredTabScreen;
}

function scheduleMainTabScreensWarmup(onComplete: () => void) {
  let cancelled = false;
  let cancelCurrentWarmup: (() => void) | undefined;
  let loaderIndex = 0;

  const warmNextLoader = () => {
    if (cancelled) return;
    const loader = mainTabScreenLoaders[loaderIndex];
    if (!loader) {
      onComplete();
      return;
    }

    cancelCurrentWarmup = scheduleIdleWork(
      () => {
        if (cancelled) return;
        loader.load();
        loaderIndex += 1;
        warmNextLoader();
      },
      {
        timeout: MAIN_TAB_WARMUP_TIMEOUT_MS,
        fallbackDelayMs: MAIN_TAB_WARMUP_FALLBACK_DELAY_MS,
      },
    );
  };

  warmNextLoader();
  return () => {
    cancelled = true;
    cancelCurrentWarmup?.();
  };
}

const DiscoverWrapper = createDeferredTabScreen(discoverScreenLoader);
const SavedWrapper = createDeferredTabScreen(savedScreenLoader);
const ProfileWrapper = createDeferredTabScreen(profileScreenLoader);

const ReviewsWrapper = createDeferredTabScreen(reviewsScreenLoader);

function LegacyCreateRedirect() {
  const navigation = useNavigation<MaterialTopTabNavigationProp<MainTabParamList>>();
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated) return;
      navigation.jumpTo("Reviews");
      navigation.getParent<NavigationProp<RootStackParamList>>()?.navigate("ReviewStack", {
        screen: "ReviewMain",
      });
    }, [isAuthenticated, navigation]),
  );
  return null;
}

/**
 * The Home route stays registered for existing resets to `MainTabs > Home`. The redirect stays
 * inert: it renders no Discover instance (that would mount extra
 * Home trees and duplicate feed requests) and only redirects
 * while focused, so tab preloading can never bounce the user off Profile.
 */
function ReleaseLandingRedirect() {
  const navigation = useNavigation<MaterialTopTabNavigationProp<MainTabParamList>>();

  useFocusEffect(
    useCallback(() => {
      navigation.navigate("Discover");
    }, [navigation]),
  );

  return <TabScreenLoadingPlaceholder />;
}

/**
 * One tab in the bar. iOS draws the SF Symbol (outline, then the filled one while selected, as
 * the system tab bar does); Android and web draw the Lucide icon.
 */
type TabItem = {
  key: string;
  route?: MaterialTopTabBarProps["state"]["routes"][number];
  icon: typeof House;
  symbol: SFSymbol;
  focusedSymbol: SFSymbol;
  label: string;
};

function CustomTabBar({ state, navigation }: MaterialTopTabBarProps) {
  const { componentSizes, palette, spacing } = useHungryTheme();
  const styles = createStyles();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const requireAccount = useRequireAccount();
  const loopEnabled = useAchievementsLoopEnabled();
  const nextStamp = useNextStamp();
  const profileRing = loopEnabled && isAuthenticated ? nextStamp?.fraction : undefined;
  const routeByName = new Map(state.routes.map((route) => [route.name, route]));
  // Discover is the home page. The middle button writes a review; it looks like any other tab.
  const tabItems = [
    {
      key: "Discover",
      route: routeByName.get("Discover"),
      icon: House,
      symbol: "house",
      focusedSymbol: "house.fill",
      label: t("tab.home"),
    },
    ...(FEATURE_FLAGS.reviewCreationEnabled
      ? [
          {
            key: "Reviews",
            route: routeByName.get("Reviews"),
            icon: MessageSquare,
            symbol: "text.bubble",
            focusedSymbol: "text.bubble.fill",
            label: t("tab.reviews"),
          },
        ]
      : []),
    ...(FEATURE_FLAGS.favouritesEnabled
      ? [
          {
            key: "Saved",
            route: routeByName.get("Saved"),
            icon: Bookmark,
            symbol: "bookmark",
            focusedSymbol: "bookmark.fill",
            label: t("tab.saved"),
          },
        ]
      : []),
    {
      key: "Profile",
      route: routeByName.get("Profile"),
      icon: User,
      symbol: "person",
      focusedSymbol: "person.fill",
      label: t("tab.profile"),
    },
  ].filter((item) => item.route) as TabItem[];

  return (
    <GlassSurface
      variant="elevated"
      borderRadius={0}
      style={[
        styles.tabBarContainer,
        {
          height: componentSizes.bottomTabBar + tabBarBottomPadding(insets.bottom, spacing[2]),
          paddingBottom: tabBarBottomPadding(insets.bottom, spacing[2]),
          paddingTop: spacing[2],
          borderTopWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <View accessibilityRole="tablist" style={{ flexDirection: "row", flex: 1 }}>
        {tabItems.map((item) => {
          const route = item.route;
          const routeName = route?.name;
          const routeKey = route?.key ?? item.key;
          const routeIndex = route ? state.routes.indexOf(route) : -1;
          const isFocused = state.index === routeIndex;

          const onPress = () => {
            if (!routeName) return;
            const event = navigation.emit({
              type: "tabPress",
              target: routeKey,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              if (
                routeName === "Saved" &&
                !requireAccount("Sign in to see your saved dishes.", "Saved")
              )
                return;
              if (
                routeName === "Profile" &&
                !requireAccount("Sign in to see your profile.", "Profile")
              )
                return;
              navigation.navigate(routeName);
            }
          };

          const onPressIn = () => {
            scheduleMainTabRouteWarmup(routeName);
          };

          const Icon = item.icon;

          return (
            <AppBottomTabItem
              key={routeKey}
              accessibilityLabel={item.label}
              focused={isFocused}
              icon={Icon}
              symbol={item.symbol}
              focusedSymbol={item.focusedSymbol}
              label={item.label}
              onPress={onPress}
              onPressIn={onPressIn}
              ringFraction={routeName === "Profile" ? profileRing : undefined}
            />
          );
        })}
      </View>
    </GlassSurface>
  );
}

function CustomSwipeTabNavigator() {
  const reduceMotion = useReduceMotion();
  const [tabPreloadEnabled, setTabPreloadEnabled] = useState(false);

  useEffect(() => {
    const cancelWarmup = scheduleMainTabScreensWarmup(() => setTabPreloadEnabled(true));
    return () => cancelWarmup();
  }, []);

  return (
    <Tab.Navigator
      id="Tabs"
      initialRouteName="Discover"
      tabBar={(props: MaterialTopTabBarProps) => <CustomTabBar {...props} />}
      // The pages in the swipe order come first; a route that only redirects sits after them, so a
      // drag never uncovers it. Edge swipes drag the pages along; the tab bar switches at once.
      pageCount={MAIN_TAB_ORDER.length}
      mountAllPages={tabPreloadEnabled}
      reduceMotion={reduceMotion}
    >
      <Tab.Screen name="Discover" component={DiscoverWrapper} />
      {FEATURE_FLAGS.reviewCreationEnabled ? (
        <Tab.Screen name="Reviews" component={ReviewsWrapper} />
      ) : null}
      {FEATURE_FLAGS.favouritesEnabled ? (
        <Tab.Screen name="Saved" component={SavedWrapper} />
      ) : null}
      <Tab.Screen name="Profile" component={ProfileWrapper} />
      <Tab.Screen name="Home" component={ReleaseLandingRedirect} />
      {FEATURE_FLAGS.reviewCreationEnabled ? (
        <Tab.Screen name="Create" component={LegacyCreateRedirect} />
      ) : null}
    </Tab.Navigator>
  );
}

// Native bottom tabs are available only in the iOS shell.
const NativeTab = Platform.OS === "ios" ? createNativeBottomTabNavigator<MainTabParamList>() : null;

function withNativeTabAliases<Action extends NavigationAction>(
  router: Router<TabNavigationState<MainTabParamList>, Action>,
): Partial<Router<TabNavigationState<MainTabParamList>, Action>> {
  return {
    getStateForAction(state, action, options) {
      const payload = (action as { payload?: { name?: string } }).payload;
      const name = payload?.name;
      const alias = name === "Home" ? "Discover" : undefined;
      const mapped =
        (action.type === "NAVIGATE" || action.type === "JUMP_TO") && alias
          ? ({ ...action, payload: { ...payload, name: alias } } as Action)
          : action;
      return router.getStateForAction(state, mapped, options);
    },
  };
}

function NativeTabNavigator() {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const requireAccount = useRequireAccount();
  const handoff = useRef<NativeTabSwipeHandoff>(null);
  const { t } = useTranslation();
  const tab = (symbol: SFSymbol, focusedSymbol: SFSymbol, label: string) => ({
    tabBarLabel: label,
    tabBarIcon: ({ focused }: { focused: boolean }) => ({
      type: "sfSymbol" as const,
      name: focused ? focusedSymbol : symbol,
    }),
  });

  if (!NativeTab) return <CustomSwipeTabNavigator />;

  return (
    <NativeTab.Navigator
      id="Tabs"
      initialRouteName="Discover"
      UNSTABLE_router={withNativeTabAliases}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.orangeText,
      }}
      screenLayout={({ children, navigation, route }) => (
        <NativeTabSwipeScene
          tabKey={route.name}
          order={MAIN_TAB_ORDER}
          handoff={handoff}
          reduceMotion={reduceMotion}
          backgroundColor={palette.bg}
          jumpTo={(key) => {
            if (key === "Saved" && !requireAccount("Sign in to see your saved dishes.", "Saved")) {
              return;
            }
            if (key === "Profile" && !requireAccount("Sign in to see your profile.", "Profile")) {
              return;
            }
            warmMainTabRoute(key);
            navigation.dispatch(TabActions.jumpTo(key));
          }}
        >
          {children}
        </NativeTabSwipeScene>
      )}
      screenListeners={{
        tabPress: (event) => {
          const targetTab = event.target?.split("-")[0];
          const ev = event as unknown as { preventDefault?: () => void };
          if (
            targetTab === "Saved" &&
            !requireAccount("Sign in to see your saved dishes.", "Saved")
          ) {
            ev.preventDefault?.();
            return;
          }
          if (
            targetTab === "Profile" &&
            !requireAccount("Sign in to see your profile.", "Profile")
          ) {
            ev.preventDefault?.();
            return;
          }
          handoff.current = null;
          scheduleMainTabRouteWarmup(targetTab);
        },
      }}
    >
      <NativeTab.Screen
        name="Discover"
        component={DiscoverWrapper}
        options={tab("house", "house.fill", t("tab.home"))}
      />
      {FEATURE_FLAGS.reviewCreationEnabled ? (
        <NativeTab.Screen
          name="Reviews"
          component={ReviewsWrapper}
          options={tab("text.bubble", "text.bubble.fill", t("tab.reviews"))}
        />
      ) : null}
      {FEATURE_FLAGS.favouritesEnabled ? (
        <NativeTab.Screen
          name="Saved"
          component={SavedWrapper}
          options={tab("bookmark", "bookmark.fill", t("tab.saved"))}
        />
      ) : null}
      <NativeTab.Screen
        name="Profile"
        component={ProfileWrapper}
        options={tab("person", "person.fill", t("tab.profile"))}
      />
    </NativeTab.Navigator>
  );
}

export function SwipeableTabNavigator() {
  return (
    <>
      {NativeTab && FEATURE_FLAGS.nativeTabBarEnabled ? (
        <NativeTabNavigator />
      ) : (
        <CustomSwipeTabNavigator />
      )}
      {FEATURE_FLAGS.hungryPlusPaywallEnabled ? <HungryPlusTourOverlay /> : null}
    </>
  );
}

const createStyles = () =>
  StyleSheet.create({
    tabBarContainer: {
      flexDirection: "row",
      borderTopWidth: 0,
      elevation: 0,
      shadowOpacity: 0,
    },
  });

const styles = StyleSheet.create({
  tabPage: { flex: 1 },
  loadingPlaceholder: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
});
