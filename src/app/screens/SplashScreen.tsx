/**
 * SplashScreen — animated brand intro and mandatory-auth entry router.
 *
 * The splash only stays up until auth/bootstrap is ready, with a short
 * minimum (motion.splashTotal) so the logo animation does not flash. When Home can open on
 * its saved results, the logo never starts and there is no minimum.
 * New users go to onboarding (which ends at sign-up/sign-in); signed-out
 * returning users go to Login. Main app screens never mount without a session.
 * A signed-in merchant who left the app in Merchant mode reopens in the Merchant Centre.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { View, Animated, StyleSheet } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import Constants from "expo-constants";

import type { MainTabParamList, RootStackParamList } from "@/app/navigation/navigationTypes";
import { onboardingEntryRoute } from "@/app/navigation/onboardingEntry";
import { hasSavedHomeFeed, warmHomeFeed } from "@/features/discover/warmHomeFeed";
import { warmReviewFeed as warmLocalReviewFeed } from "@/features/review/warmReviewFeed";
import { warmReviewFeed } from "@/features/review/reviewFeedCache";
import { getServiceProvider } from "@/lib/services/serviceProvider";
import { HUNGRY_LOGO_ICON, HUNGRY_LOGO_STANDARD_SIZE } from "@/constants/brandAssets";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useMerchantStore } from "@/store/useMerchantStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme, type HungryTheme } from "@/theme";
import { AppText } from "@/components/ui";

const SAFE_MAIN_TAB_RETURNS = new Set<keyof MainTabParamList>([
  "Home",
  "Discover",
  "Reviews",
  "Create",
  "Saved",
  "Profile",
]);
const SAFE_ROOT_RETURNS = new Set<keyof RootStackParamList>([
  "StallDetail",
  "DishDetail",
  "SearchHome",
  "SearchResults",
  "BrowseDishes",
  "FoodStyles",
  "BrowseStalls",
  "DiscoverMap",
  "DecideForMeResult",
  "MapZoomedIn",
  "Post",
  "ReviewStack",
  "Reviews",
  "HandleLink",
  "AdaptiveTasteQuiz",
  "WheelStack",
  "ActivityInbox",
  "ActivityPostDetail",
  "Crave",
  "PortfolioPublicView",
  "QuickBites",
  "Favourites",
  "ReviewHistory",
  "Settings",
  "EditProfile",
  "UserProfile",
]);

type Props = NativeStackScreenProps<RootStackParamList, "Splash">;

/** If session hydration never reports back (e.g. corrupt storage), stop waiting. */
const HYDRATION_FALLBACK_MS = 5000;
/** How long the logo waits to hear whether Home has saved results on this phone. */
const SAVED_HOME_CHECK_MS = 150;

export function SplashScreen({ navigation }: Props) {
  const hasCompletedOnboarding = useSessionStore((state) => state.hasCompletedOnboarding);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const returningAccountIntent = useSessionStore((state) => state.returningAccountIntent);
  const isAuthReady = useSessionStore((state) => state.isAuthReady);
  const returnRoute = useSessionStore((state) => state.returnRoute);
  const setReturnRoute = useSessionStore((state) => state.setReturnRoute);
  const merchantModeRestore = useMerchantStore((state) => state.merchantModeRestore);
  const dismissMerchantModeRestore = useMerchantStore((state) => state.dismissMerchantModeRestore);
  const { palette, motion, spacing, radii, typography } = useHungryTheme();
  const appVersion = Constants.expoConfig?.version ?? "0.1.0";
  const reduceMotion = useReduceMotion();
  const styles = useMemo(
    () => createStyles({ palette, typography, spacing, radii }),
    [palette, radii, spacing, typography],
  );

  // ── Animated values ───────────────────────────────────────────────────────
  const logoScale = useRef(new Animated.Value(0.94)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const dotScale = useRef(new Animated.Value(0.9)).current;
  const dotOpacity = useRef(new Animated.Value(0)).current;
  const [mountedAt] = useState(() => Date.now());
  // Only a signed-in diner who has finished onboarding lands on Home, so only they warm its feed.
  const opensHome =
    isAuthReady && isAuthenticated && hasCompletedOnboarding && merchantModeRestore !== "restore";
  // Decided once, as the splash opens: a logo that has started to show always gets its minimum.
  const mayOpenSavedHome = opensHome && merchantModeRestore === "none" && !returnRoute;
  const [savedHome, setSavedHome] = useState<"checking" | "ready" | "none">(
    mayOpenSavedHome ? "checking" : "none",
  );
  const opensSavedHome = mayOpenSavedHome && savedHome === "ready";
  const holdsLogo = mayOpenSavedHome && savedHome !== "none";
  const leftForSavedHome = useRef(false);

  useEffect(() => {
    if (savedHome !== "checking") return;
    let active = true;
    const settle = (ready: boolean) => {
      if (active) setSavedHome(ready ? "ready" : "none");
      active = false;
    };
    const timer = setTimeout(() => settle(false), SAVED_HOME_CHECK_MS);
    void hasSavedHomeFeed().then(settle, () => settle(false));
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [savedHome]);

  useEffect(() => {
    if (holdsLogo) return;
    if (reduceMotion) {
      // Reduce Motion: show the final frame without scaling or springs.
      logoScale.setValue(1);
      logoOpacity.setValue(1);
      taglineOpacity.setValue(1);
      dotScale.setValue(1);
      dotOpacity.setValue(1);
      return;
    }
    // Staggered entrance animation
    Animated.sequence([
      // Logo scales in.
      Animated.parallel([
        Animated.spring(logoScale, {
          toValue: 1,
          damping: 22,
          mass: 0.8,
          stiffness: 240,
          useNativeDriver: true,
        }),
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: motion.splashFast,
          useNativeDriver: true,
        }),
      ]),

      // Tagline + dot fade in together
      Animated.parallel([
        Animated.timing(taglineOpacity, {
          toValue: 1,
          duration: motion.splashReveal,
          useNativeDriver: true,
        }),
        Animated.spring(dotScale, {
          toValue: 1,
          damping: 20,
          stiffness: 240,
          useNativeDriver: true,
        }),
        Animated.timing(dotOpacity, {
          toValue: 1,
          duration: motion.splashDot,
          useNativeDriver: true,
        }),
      ]),
    ]).start();
  }, [
    dotOpacity,
    dotScale,
    holdsLogo,
    logoOpacity,
    logoScale,
    motion.splashDot,
    motion.splashFast,
    motion.splashReveal,
    reduceMotion,
    taglineOpacity,
  ]);

  useEffect(() => {
    if (isAuthReady) return;
    const timer = setTimeout(() => {
      const session = useSessionStore.getState();
      if (!session.hasHydrated) session.markHydrated();
    }, HYDRATION_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [isAuthReady]);

  useEffect(() => {
    if (!opensHome) return;
    let active = true;
    void warmHomeFeed().finally(() => {
      if (!active && !(leftForSavedHome.current && useSessionStore.getState().isAuthenticated)) {
        return;
      }
      // The Reviews tab opens on the same first page: start it once Home's first page settles
      // so cold-start RPCs do not contend for database connections.
      // A restored session whose profile has not loaded yet has no account id to key it by.
      const viewerId = useProfileStore.getState().profile.id;
      if (
        getServiceProvider().mode === "supabase" &&
        (!isAuthenticated || viewerId !== "guest-user")
      ) {
        void warmReviewFeed(viewerId);
      } else {
        void warmLocalReviewFeed();
      }
    });
    return () => {
      active = false;
    };
  }, [isAuthenticated, opensHome]);

  // Leave as soon as auth/bootstrap is ready, keeping only a short minimum.
  useEffect(() => {
    if (!isAuthReady) {
      return;
    }
    // A remembered Merchant mode waits for the session's merchant account check.
    if (merchantModeRestore === "checking" && hasCompletedOnboarding) {
      return;
    }

    const remaining = opensSavedHome
      ? 0
      : Math.max(0, motion.splashTotal - (Date.now() - mountedAt));
    const timer = setTimeout(() => {
      leftForSavedHome.current = opensSavedHome;
      if (!isAuthenticated && useSessionStore.getState().isGuestBrowsing) {
        dismissMerchantModeRestore();
        navigation.reset({ index: 0, routes: [{ name: "MainTabs", params: { screen: "Home" } }] });
        return;
      }
      // Fresh users complete local onboarding before they are offered account
      // creation/sign-in. Main app screens never mount during either step.
      if (!hasCompletedOnboarding && returningAccountIntent && !isAuthenticated) {
        // Welcome's "Sign in" was tapped last: back to Login, not through onboarding again.
        dismissMerchantModeRestore();
        navigation.reset({
          index: 0,
          routes: [{ name: "AuthStack", params: { screen: "Login" } }],
        });
        return;
      }

      if (!hasCompletedOnboarding) {
        // Onboarding comes first; a remembered Merchant mode is forgotten, not kept for later.
        // A run left unfinished in the last 24 hours reopens on its step, with its answers.
        dismissMerchantModeRestore();
        navigation.reset({
          index: 0,
          routes: [onboardingEntryRoute()],
        });
        return;
      }

      if (!isAuthenticated) {
        // Finished onboarding here but never made an account: back to the account
        // step, not a "Welcome back" sign-in screen.
        if (useSessionStore.getState().onboardingCompletionPending) {
          navigation.reset({
            index: 0,
            routes: [{ name: "OnboardingStack", params: { screen: "OnboardingAuth" } }],
          });
          return;
        }
        navigation.reset({
          index: 0,
          routes: [{ name: "AuthStack", params: { screen: "Login" } }],
        });
        return;
      }

      const pending = returnRoute;
      setReturnRoute(undefined);
      if (merchantModeRestore === "restore") {
        navigation.reset({
          index: 0,
          routes: [{ name: "MerchantTabs", params: { screen: "Dashboard" } }],
        });
        return;
      }

      if (
        FEATURE_FLAGS.reviewCreationEnabled &&
        (pending === "Create" ||
          (typeof pending === "object" &&
            pending?.name === "MainTabs" &&
            pending.params?.screen === "Create"))
      ) {
        navigation.reset({
          index: 1,
          routes: [
            { name: "MainTabs", params: { screen: "Reviews" } },
            { name: "ReviewStack", params: { screen: "ReviewMain" } },
          ],
        });
        return;
      }

      if (
        typeof pending === "string" &&
        SAFE_MAIN_TAB_RETURNS.has(pending as keyof MainTabParamList)
      ) {
        navigation.reset({
          index: 0,
          routes: [
            {
              name: "MainTabs",
              params: { screen: pending as keyof MainTabParamList },
            },
          ],
        });
        return;
      }

      if (
        pending &&
        typeof pending === "object" &&
        SAFE_ROOT_RETURNS.has(pending.name as keyof RootStackParamList)
      ) {
        navigation.reset({
          index: 1,
          routes: [
            { name: "MainTabs", params: { screen: "Home" } },
            {
              name: pending.name as keyof RootStackParamList,
              params: pending.params,
            } as never,
          ],
        });
        return;
      }

      navigation.reset({
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      });
    }, remaining);

    return () => clearTimeout(timer);
  }, [
    dismissMerchantModeRestore,
    hasCompletedOnboarding,
    returningAccountIntent,
    isAuthenticated,
    isAuthReady,
    merchantModeRestore,
    motion.splashTotal,
    mountedAt,
    navigation,
    opensSavedHome,
    returnRoute,
    setReturnRoute,
  ]);

  return (
    <View style={styles.root}>
      {/* Brand lockup */}
      <View style={styles.lockup}>
        <Animated.Image
          source={HUNGRY_LOGO_ICON}
          resizeMode="contain"
          accessibilityLabel="Hungry logo"
          accessibilityRole="image"
          style={{
            height: HUNGRY_LOGO_STANDARD_SIZE,
            opacity: logoOpacity,
            transform: [{ scale: logoScale }],
            width: HUNGRY_LOGO_STANDARD_SIZE,
          }}
        />

        {/* Pulsing orange dot */}
        <Animated.View
          style={{
            opacity: dotOpacity,
            transform: [{ scale: dotScale }],
            alignSelf: "flex-end",
            marginBottom: spacing[2],
          }}
        >
          <View
            style={[styles.dot, { backgroundColor: palette.orange, borderRadius: radii.pill }]}
          />
        </Animated.View>
      </View>

      {/* Tagline */}
      <Animated.View style={{ opacity: taglineOpacity }}>
        <AppText variant="body" tone="secondary" style={styles.tagline}>
          Find the dish. Not just the restaurant.
        </AppText>
      </Animated.View>

      {/* Version stamp: development builds only. */}
      {__DEV__ ? (
        <Animated.View
          style={{
            opacity: taglineOpacity,
            position: "absolute",
            bottom: spacing[12],
          }}
        >
          <AppText variant="micro" tone="muted">
            Hungry v{appVersion} · Singapore
          </AppText>
        </Animated.View>
      ) : null}
    </View>
  );
}

const createStyles = ({
  palette,
  typography,
  spacing,
  radii,
}: Pick<HungryTheme, "palette" | "typography" | "spacing" | "radii">) =>
  StyleSheet.create({
    root: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: palette.bg,
      gap: spacing[4],
    },
    lockup: {
      alignItems: "center",
    },
    dot: {
      width: 10,
      height: 10,
    },
    tagline: {
      ...typography.body,
      letterSpacing: 0.2,
      color: palette.textSecondary,
    },
  });
