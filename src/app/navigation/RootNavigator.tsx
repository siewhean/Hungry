import * as Linking from "expo-linking";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  NavigationContainer,
  StackActions,
  createNavigationContainerRef,
  getPathFromState,
  type Theme,
} from "@react-navigation/native";
import {
  createNativeStackNavigator,
  type NativeStackScreenProps,
} from "@react-navigation/native-stack";

import { SplashScreen } from "@/app/screens/SplashScreen";
import { AuthStack } from "@/app/screens/auth/AuthStack";
import { OnboardingStack } from "@/app/screens/onboarding/OnboardingStack";
import { PointsScoreBar } from "@/components/leaderboard/PointsScoreBar";
import { CostumeUnlockModal } from "@/components/mascot/CostumeUnlockModal";
import { FloatingToast } from "@/components/ui";
import { trackScreen } from "@/features/feedback/screenTracking";
import { UserProfileScreen } from "@/app/screens/profile/UserProfileScreen";

import { useSessionStore } from "@/store/useSessionStore";
import { isMerchantModeActive, useMerchantStore } from "@/store/useMerchantStore";
import { useUIStore } from "@/store/useUIStore";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { isE2eDeveloperLauncherBuild } from "@/lib/runtime/e2eDeveloperLauncher";
import type { MainTabParamList, RootStackParamList } from "./navigationTypes";
import { onboardingEntryRoute } from "./onboardingEntry";
import { SwipeableTabNavigator } from "./SwipeableTabNavigator";
import { useAccountDeletionGracePrompt } from "@/features/auth/useAccountDeletionGracePrompt";
import { createRootLinking, withoutEmailParam } from "./linking";
import { getInitialNotificationUrl, subscribeToNotificationOpens } from "@/lib/notifications/push";

const RootStack = createNativeStackNavigator<RootStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

type RootRouteName = keyof RootStackParamList;
type MainTabRouteName = keyof MainTabParamList;

const MAIN_TAB_ROUTES = new Set<MainTabRouteName>([
  "Home",
  "Discover",
  "Reviews",
  "Create",
  "Saved",
  "Profile",
]);

const ROOT_ROUTE_NAMES = new Set<RootRouteName>([
  "Splash",
  "AuthStack",
  "OnboardingStack",
  "MainTabs",
  "MerchantTabs",
  "StallDetail",
  "StallVisited",
  "ReportProblem",
  "SuggestOpeningHours",
  "SuggestDish",
  "MerchantClaimExplainer",
  "DishDetail",
  "DishReviews",
  "Reviews",
  "AdaptiveTasteQuiz",
  "HandleLink",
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
  "WheelStack",
  "ActivityInbox",
  "ActivityPostDetail",
  "ReviewDetail",
  "FollowRequests",
  "BlockedAndHidden",
  "UserFollowers",
  "PlacePeople",
  "FoodRanking",
  "RankFood",
  "RankingStyle",
  "UserFollowing",
  "Crave",
  "MusicSelection",
  "QuickBites",
  "DeveloperLauncher",
  "Favourites",
  "ReviewHistory",
  "Settings",
  "EditProfile",
  "ChangePassword",
  "DesignGallery",
  "HungryPlusPaywall",
  "PostComposerV2",
  "StoryViewer",
  "AddStory",
  "PassportScreen",
  "WeeklyRecap",
  "MissionsScreen",
  "PortfolioPublicView",
  "PortfolioDetail",
  "PortfolioCreate",
  "Leaderboard",
  "FollowingFeed",
  "AdminPortfolioFlags",
  "Offline",
  "NotFound",
  "UserProfile",
]);

const PROTECTED_MAIN_TAB_ROUTES = new Set<MainTabRouteName>(["Profile", "Saved", "Create"]);

const PROTECTED_ROOT_ROUTES = new Set<RootRouteName>([
  "MerchantTabs",
  "Post",
  "PostComposerV2",
  "ActivityInbox",
  "FollowRequests",
  "BlockedAndHidden",
  "UserFollowers",
  "PlacePeople",
  "RankFood",
  "RankingStyle",
  "UserFollowing",
  "EditProfile",
  "ChangePassword",
  "Settings",
  "Favourites",
  "ReviewHistory",
  "ReviewStack",
  "AddStory",
  "MusicSelection",
  "MerchantClaimExplainer",
  "StallVisited",
  "PassportScreen",
  "WeeklyRecap",
  "MissionsScreen",
  "Leaderboard",
  "FollowingFeed",
  "AdminPortfolioFlags",
  "PortfolioDetail",
  "PortfolioCreate",
]);

function isMainTabRouteName(value: string): value is MainTabRouteName {
  return MAIN_TAB_ROUTES.has(value as MainTabRouteName);
}

function isRootRouteName(value: string): value is RootRouteName {
  return ROOT_ROUTE_NAMES.has(value as RootRouteName);
}

function isReleaseRouteAvailable(routeName: RootRouteName | MainTabRouteName): boolean {
  switch (routeName) {
    case "Create":
    case "Reviews":
    case "ReviewHistory":
    case "ReviewStack":
      return FEATURE_FLAGS.reviewCreationEnabled;
    case "Favourites":
    case "Saved":
      return FEATURE_FLAGS.favouritesEnabled;
    case "DiscoverMap":
    case "MapZoomedIn":
      return FEATURE_FLAGS.mapEnabled;
    case "Post":
      return FEATURE_FLAGS.postCreationEnabled;
    case "WheelStack":
      return FEATURE_FLAGS.hungryWheelEnabled;
    case "ActivityInbox":
    case "ActivityPostDetail":
      return FEATURE_FLAGS.activityEnabled;
    case "Crave":
      return FEATURE_FLAGS.craveEnabled;
    case "HungryPlusPaywall":
      return FEATURE_FLAGS.hungryPlusPaywallEnabled;
    default:
      return true;
  }
}

type MainTabsRouteState = {
  params?: unknown;
  state?: { index?: number; routes: readonly { name: string }[] };
};

function getMainTabScreen({ params, state }: MainTabsRouteState): MainTabRouteName {
  const selectedTab = state?.routes[state.index ?? 0]?.name;
  if (selectedTab && isMainTabRouteName(selectedTab)) return selectedTab;
  if (params && typeof params === "object" && "screen" in params) {
    const screen = (params as { screen?: unknown }).screen;
    if (typeof screen === "string" && isMainTabRouteName(screen)) {
      return screen;
    }
  }
  return "Home";
}

function toPendingRoute(route: { name: string; params?: unknown }) {
  return {
    name: route.name,
    params:
      typeof route.params === "object" && route.params
        ? (route.params as Record<string, unknown>)
        : undefined,
  };
}

/** The current top route as a return route, or undefined on Splash/auth/onboarding. */
function getActiveReturnRoute() {
  const rootState = navigationRef.getRootState();
  const activeRoute = rootState?.routes[rootState.index];
  if (!activeRoute) return undefined;
  if (
    activeRoute.name === "Splash" ||
    activeRoute.name === "AuthStack" ||
    activeRoute.name === "OnboardingStack"
  ) {
    return undefined;
  }
  if (activeRoute.name === "MainTabs") return getMainTabScreen(activeRoute);
  return toPendingRoute(activeRoute);
}

function isAuthRequiredRoute(route: MainTabsRouteState & { name: string }): boolean {
  if (route.name === "MainTabs") {
    return PROTECTED_MAIN_TAB_ROUTES.has(getMainTabScreen(route));
  }
  return PROTECTED_ROOT_ROUTES.has(route.name as RootRouteName);
}

const loadDishSearchScreen = () =>
  (
    require("@/app/screens/search/DishSearchScreen") as typeof import("@/app/screens/search/DishSearchScreen")
  ).DishSearchScreen;
const loadSearchResultsScreen = () =>
  (
    require("@/app/screens/search/SearchResultsScreen") as typeof import("@/app/screens/search/SearchResultsScreen")
  ).SearchResultsScreen;
const loadBrowseDishesScreen = () =>
  (
    require("@/app/screens/search/SearchResultsScreen") as typeof import("@/app/screens/search/SearchResultsScreen")
  ).BrowseDishesScreen;
const loadFoodStylesScreen = () =>
  (
    require("@/app/screens/discover/FoodStylesScreen") as typeof import("@/app/screens/discover/FoodStylesScreen")
  ).FoodStylesScreen;
const loadBrowseStallsScreen = () =>
  (
    require("@/app/screens/search/SearchResultsScreen") as typeof import("@/app/screens/search/SearchResultsScreen")
  ).BrowseStallsScreen;
const loadHomeMapScreen = () =>
  (
    require("@/app/screens/discover/HomeMapScreen") as typeof import("@/app/screens/discover/HomeMapScreen")
  ).HomeMapScreen;
const loadMapZoomedInScreen = () =>
  (
    require("@/app/screens/discover/MapZoomedInScreen") as typeof import("@/app/screens/discover/MapZoomedInScreen")
  ).MapZoomedInScreen;
const loadEditProfileScreen = () =>
  (
    require("@/app/screens/profile/EditProfileScreen") as typeof import("@/app/screens/profile/EditProfileScreen")
  ).EditProfileScreen;
const loadChangePasswordScreen = () =>
  (
    require("@/app/screens/profile/ChangePasswordScreen") as typeof import("@/app/screens/profile/ChangePasswordScreen")
  ).ChangePasswordScreen;
const loadFavouritesScreen = () =>
  (
    require("@/app/screens/profile/FavouritesScreen") as typeof import("@/app/screens/profile/FavouritesScreen")
  ).FavouritesScreen;
const loadReviewHistoryScreen = () =>
  (
    require("@/app/screens/profile/ReviewHistoryScreen") as typeof import("@/app/screens/profile/ReviewHistoryScreen")
  ).ReviewHistoryScreen;
const loadSettingsScreen = () =>
  (
    require("@/app/screens/profile/SettingsScreen") as typeof import("@/app/screens/profile/SettingsScreen")
  ).SettingsScreen;
const loadDishDetailScreenV2 = () =>
  (
    require("@/app/screens/detail/DishDetailScreenV2") as typeof import("@/app/screens/detail/DishDetailScreenV2")
  ).DishDetailScreenV2;
const loadReviewsScreen = () =>
  (
    require("@/app/screens/review/ReviewFeedScreen") as typeof import("@/app/screens/review/ReviewFeedScreen")
  ).ReviewFeedScreen;
const loadAdaptiveTasteQuizScreen = () =>
  (
    require("@/app/screens/discover/AdaptiveTasteQuizScreen") as typeof import("@/app/screens/discover/AdaptiveTasteQuizScreen")
  ).AdaptiveTasteQuizScreen;
const loadHandleLinkScreen = () =>
  (
    require("@/app/screens/profile/ProfileHandleLinkScreen") as typeof import("@/app/screens/profile/ProfileHandleLinkScreen")
  ).ProfileHandleLinkScreen;
const loadDishReviewsScreen = () =>
  (
    require("@/app/screens/detail/DishReviewsScreen") as typeof import("@/app/screens/detail/DishReviewsScreen")
  ).DishReviewsScreen;
const loadStallDetailScreen = () =>
  (
    require("@/app/screens/detail/StallDetailScreen") as typeof import("@/app/screens/detail/StallDetailScreen")
  ).StallDetailScreen;
const loadPortfolioDetailScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioDetailScreen") as typeof import("@/app/screens/portfolio/PortfolioDetailScreen")
  ).PortfolioDetailScreen;
const loadPortfolioCreateScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioCreateScreen") as typeof import("@/app/screens/portfolio/PortfolioCreateScreen")
  ).PortfolioCreateScreen;
const loadPortfolioEditScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioEditScreen") as typeof import("@/app/screens/portfolio/PortfolioEditScreen")
  ).PortfolioEditScreen;
const loadPortfolioItemPickerScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioItemPickerScreen") as typeof import("@/app/screens/portfolio/PortfolioItemPickerScreen")
  ).PortfolioItemPickerScreen;
const loadPortfolioCollaboratorsScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioCollaboratorsScreen") as typeof import("@/app/screens/portfolio/PortfolioCollaboratorsScreen")
  ).PortfolioCollaboratorsScreen;
const loadReportProblemScreen = () =>
  (
    require("@/app/screens/detail/ReportProblemScreen") as typeof import("@/app/screens/detail/ReportProblemScreen")
  ).ReportProblemScreen;
const loadSuggestOpeningHoursScreen = () =>
  (
    require("@/app/screens/detail/SuggestOpeningHoursScreen") as typeof import("@/app/screens/detail/SuggestOpeningHoursScreen")
  ).SuggestOpeningHoursScreen;
const loadSuggestDishScreen = () =>
  (
    require("@/app/screens/detail/SuggestDishScreen") as typeof import("@/app/screens/detail/SuggestDishScreen")
  ).SuggestDishScreen;
const loadStallVisitedScreen = () =>
  (
    require("@/app/screens/detail/StallVisitedScreen") as typeof import("@/app/screens/detail/StallVisitedScreen")
  ).StallVisitedScreen;
const loadMerchantClaimExplainerScreen = () =>
  (
    require("@/app/screens/detail/MerchantClaimExplainerScreen") as typeof import("@/app/screens/detail/MerchantClaimExplainerScreen")
  ).MerchantClaimExplainerScreen;
const loadReviewStack = () =>
  (require("@/app/screens/review/ReviewStack") as typeof import("@/app/screens/review/ReviewStack"))
    .ReviewStack;
const loadWheelStack = () =>
  (require("@/app/screens/wheel/WheelStack") as typeof import("@/app/screens/wheel/WheelStack"))
    .WheelStack;
const loadActivityInboxScreen = () =>
  (
    require("@/app/screens/home/ActivityInboxScreen") as typeof import("@/app/screens/home/ActivityInboxScreen")
  ).ActivityInboxScreen;
const loadActivityPostDetailScreen = () =>
  (
    require("@/app/screens/home/ActivityPostDetailScreen") as typeof import("@/app/screens/home/ActivityPostDetailScreen")
  ).ActivityPostDetailScreen;
const loadReviewDetailScreen = () =>
  (
    require("@/app/screens/review/ReviewDetailScreen") as typeof import("@/app/screens/review/ReviewDetailScreen")
  ).ReviewDetailScreen;
const loadFollowRequestsScreen = () =>
  (
    require("@/app/screens/profile/FollowRequestsScreen") as typeof import("@/app/screens/profile/FollowRequestsScreen")
  ).FollowRequestsScreen;
const loadFollowingFeedScreen = () =>
  (
    require("@/app/screens/profile/FollowingFeedScreen") as typeof import("@/app/screens/profile/FollowingFeedScreen")
  ).FollowingFeedScreen;
const loadLeaderboardScreen = () =>
  (
    require("@/app/screens/profile/LeaderboardScreen") as typeof import("@/app/screens/profile/LeaderboardScreen")
  ).LeaderboardScreen;
const loadTastePaletteScreen = () =>
  (
    require("@/app/screens/profile/TastePaletteScreen") as typeof import("@/app/screens/profile/TastePaletteScreen")
  ).TastePaletteScreen;
const loadMascotCustomisationScreen = () =>
  (
    require("@/app/screens/profile/MascotCustomisationScreen") as typeof import("@/app/screens/profile/MascotCustomisationScreen")
  ).MascotCustomisationScreen;
const loadTasteCompareScreen = () =>
  (
    require("@/app/screens/profile/TasteCompareScreen") as typeof import("@/app/screens/profile/TasteCompareScreen")
  ).TasteCompareScreen;
const loadBlockedAndHiddenScreen = () =>
  (
    require("@/app/screens/profile/BlockedAndHiddenScreen") as typeof import("@/app/screens/profile/BlockedAndHiddenScreen")
  ).BlockedAndHiddenScreen;
const loadPlacePeopleScreen = () =>
  (
    require("@/app/screens/profile/PlacePeopleScreen") as typeof import("@/app/screens/profile/PlacePeopleScreen")
  ).PlacePeopleScreen;
const loadRankFoodScreen = () =>
  (
    require("@/app/screens/profile/RankFoodScreen") as typeof import("@/app/screens/profile/RankFoodScreen")
  ).RankFoodScreen;
const loadRankingStyleScreen = () =>
  (
    require("@/app/screens/profile/RankingStyleScreen") as typeof import("@/app/screens/profile/RankingStyleScreen")
  ).RankingStyleScreen;
const loadFoodRankingScreen = () =>
  (
    require("@/app/screens/profile/FoodRankingScreen") as typeof import("@/app/screens/profile/FoodRankingScreen")
  ).FoodRankingScreen;
const loadUserFollowersScreen = () =>
  (
    require("@/app/screens/profile/ProfileConnectionsScreen") as typeof import("@/app/screens/profile/ProfileConnectionsScreen")
  ).FollowersScreen;
const loadUserFollowingScreen = () =>
  (
    require("@/app/screens/profile/ProfileConnectionsScreen") as typeof import("@/app/screens/profile/ProfileConnectionsScreen")
  ).FollowingScreen;
const loadCraveScreen = () =>
  (
    require("@/app/screens/discover/CraveScreen") as typeof import("@/app/screens/discover/CraveScreen")
  ).CraveScreen;
const loadMusicSelectionScreen = () =>
  (
    require("@/app/screens/review/MusicSelectionScreen") as typeof import("@/app/screens/review/MusicSelectionScreen")
  ).MusicSelectionScreen;
const loadDecideForMeQuizScreen = () =>
  (
    require("@/app/screens/discover/DecideForMeQuizScreen") as typeof import("@/app/screens/discover/DecideForMeQuizScreen")
  ).DecideForMeQuizScreen;
const loadDecideForMeResultScreen = () =>
  (
    require("@/app/screens/discover/DecideForMeResultScreen") as typeof import("@/app/screens/discover/DecideForMeResultScreen")
  ).DecideForMeResultScreen;
const loadOfflineStateScreen = () =>
  (
    require("@/app/screens/detail/OfflineStateScreen") as typeof import("@/app/screens/detail/OfflineStateScreen")
  ).OfflineStateScreen;
const loadNotFoundScreen = () =>
  (
    require("@/app/screens/detail/NotFoundScreen") as typeof import("@/app/screens/detail/NotFoundScreen")
  ).NotFoundScreen;
const loadQuickBitesScreen = () =>
  (
    require("@/app/screens/discover/QuickBitesScreen") as typeof import("@/app/screens/discover/QuickBitesScreen")
  ).QuickBitesScreen;
const loadDesignGalleryScreen = () =>
  (
    require("@/app/screens/dev/DesignGalleryScreen") as typeof import("@/app/screens/dev/DesignGalleryScreen")
  ).DesignGalleryScreen;
const loadPostComposerScreenV2 = () =>
  (
    require("@/app/screens/post/PostComposerScreenV2") as typeof import("@/app/screens/post/PostComposerScreenV2")
  ).PostComposerScreenV2;
const loadHungryPlusPaywallScreen = () =>
  (
    require("@/app/screens/paywall/HungryPlusPaywallRouteScreen") as typeof import("@/app/screens/paywall/HungryPlusPaywallRouteScreen")
  ).HungryPlusPaywallRouteScreen;
const loadMerchantTabs = () =>
  (require("@/app/navigation/MerchantTabs") as typeof import("@/app/navigation/MerchantTabs"))
    .MerchantTabs;
const loadStoryViewerScreen = () =>
  (
    require("@/app/screens/home/StoryViewerScreen") as typeof import("@/app/screens/home/StoryViewerScreen")
  ).StoryViewerScreen;
const loadAddStoryScreen = () =>
  (
    require("@/app/screens/home/AddStoryScreen") as typeof import("@/app/screens/home/AddStoryScreen")
  ).AddStoryScreen;
const loadDeveloperLauncherScreen = () =>
  (
    require("@/app/screens/dev/DeveloperLauncherScreen") as typeof import("@/app/screens/dev/DeveloperLauncherScreen")
  ).DeveloperLauncherScreen;
// Gamification screens
const loadWeeklyRecap = () =>
  (
    require("@/app/screens/profile/WeeklyRecapScreen") as typeof import("@/app/screens/profile/WeeklyRecapScreen")
  ).WeeklyRecapScreen;
const loadPassportScreen = () =>
  (
    require("@/app/screens/profile/PassportScreen") as typeof import("@/app/screens/profile/PassportScreen")
  ).PassportScreen;
const loadMissionsScreen = () =>
  (
    require("@/app/screens/profile/MissionsScreen") as typeof import("@/app/screens/profile/MissionsScreen")
  ).MissionsScreen;
const loadPortfolioPublicViewScreen = () =>
  (
    require("@/app/screens/portfolio/PortfolioPublicViewScreen") as typeof import("@/app/screens/portfolio/PortfolioPublicViewScreen")
  ).PortfolioPublicViewScreen;
const loadAdminPortfolioFlagsScreen = () =>
  (
    require("@/app/screens/portfolio/AdminPortfolioFlagsScreen") as typeof import("@/app/screens/portfolio/AdminPortfolioFlagsScreen")
  ).AdminPortfolioFlagsScreen;

function ReviewSuccessModalHost({
  onOpenHistory,
  onOpenReview,
  onRankFood,
}: {
  onOpenHistory: () => void;
  onOpenReview: (reviewId: string) => void;
  onRankFood: (foodType: string) => void;
}) {
  const payload = useUIStore((state) => state.reviewSuccess);
  if (!payload) {
    return null;
  }

  const { ReviewSuccessModal } =
    require("@/app/screens/review/ReviewSuccessModal") as typeof import("@/app/screens/review/ReviewSuccessModal");
  return (
    <ReviewSuccessModal
      onOpenHistory={onOpenHistory}
      onOpenReview={onOpenReview}
      onRankFood={onRankFood}
    />
  );
}

/** Root routes the system presents as a modal: anything drawn at the root sits underneath them. */
const MODAL_ROOT_ROUTES = new Set<RootRouteName>([
  "StallVisited",
  "ReviewStack",
  "MerchantClaimExplainer",
  "StoryViewer",
  "AddStory",
  "HungryPlusPaywall",
]);

function topRootRouteIsModal(): boolean {
  const state = navigationRef.isReady() ? navigationRef.getRootState() : undefined;
  const name = state?.routes[state.index]?.name;
  return name !== undefined && MODAL_ROOT_ROUTES.has(name as RootRouteName);
}

function StampMomentHostMount({ onOpenPassport }: { onOpenPassport: () => void }) {
  const [modalRouteOpen, setModalRouteOpen] = useState(topRootRouteIsModal);
  const reviewSuccessOpen = useUIStore((state) => state.reviewSuccess != null);
  useEffect(() => {
    setModalRouteOpen(topRootRouteIsModal());
    return navigationRef.addListener("state", () => setModalRouteOpen(topRootRouteIsModal()));
  }, []);
  const { StampMomentHost } =
    require("@/components/gamification/StampMomentHost") as typeof import("@/components/gamification/StampMomentHost");
  // A celebration drawn while a sheet or modal is up would be hidden and time out unseen.
  return (
    <StampMomentHost
      blocked={modalRouteOpen || reviewSuccessOpen}
      onOpenPassport={onOpenPassport}
    />
  );
}

function CredEarnedToastHost() {
  if (!FEATURE_FLAGS.gamificationEnabled) {
    return null;
  }

  const { CredEarnedToast } =
    require("@/components/gamification/CredEarnedToast") as typeof import("@/components/gamification/CredEarnedToast");

  return <CredEarnedToast />;
}

function LegacyAddDishRoute({
  route,
}: {
  route: { params?: { venueId?: string; dishId?: string } };
}) {
  useEffect(() => {
    if (!navigationRef.isReady() || !useSessionStore.getState().isAuthenticated) return;
    const params = { screen: "ReviewMain", params: route.params } as const;
    navigationRef.dispatch(StackActions.replace("ReviewStack", params));
  }, [route.params]);
  return null;
}

export function RootNavigator({ theme }: { theme: Theme }) {
  const isDeveloperLauncherAvailable = __DEV__ || isE2eDeveloperLauncherBuild();
  const isGuestBrowsing = useSessionStore((state) => state.isGuestBrowsing);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const isAuthReady = useSessionStore((state) => state.isAuthReady);
  const hasCompletedOnboarding = useSessionStore((state) => state.hasCompletedOnboarding);
  const onboardingReplayActive = useSessionStore((state) => state.onboardingReplayActive);
  const authDataSource = useSessionStore((state) => state.authDataSource);
  const sessionExpired = useSessionStore((state) => state.sessionExpired);
  const passwordRecoveryInProgress = useSessionStore((state) => state.passwordRecoveryInProgress);
  const setReturnRoute = useSessionStore((state) => state.setReturnRoute);
  const isDeveloperMode = useMerchantStore((state) => state.developerMerchantMode);
  const isMerchantMode = useMerchantStore(isMerchantModeActive);
  const merchantModeRestore = useMerchantStore((state) => state.merchantModeRestore);
  const dismissMerchantModeRestore = useMerchantStore((state) => state.dismissMerchantModeRestore);
  const [launchSkippedSplash, setLaunchSkippedSplash] = useState(false);
  const resetScrollBack = useUIStore((state) => state.resetScrollBack);

  const prefix = Linking.createURL("/");
  const linking = useMemo(
    () => ({
      ...createRootLinking(prefix, () => {
        const state = useSessionStore.getState();
        return {
          isAuthReady: state.isAuthReady,
          isAuthenticated: state.isAuthenticated,
          isGuestBrowsing: state.isGuestBrowsing,
          hasCompletedOnboarding: state.hasCompletedOnboarding,
          onboardingCompletionPending: state.onboardingCompletionPending,
          returningAccountIntent: state.returningAccountIntent,
          onAuthRedirect: (route) => {
            state.setReturnRoute({ name: route.name, params: route.params });
          },
        };
      }),
      getPathFromState: withoutEmailParam(getPathFromState),
      // Tapped push notifications open their deep link through the same linking rules.
      getInitialURL: async () => {
        const guestEntryUrl = useSessionStore.getState().guestEntryUrl;
        if (guestEntryUrl) useSessionStore.setState({ guestEntryUrl: undefined });
        return guestEntryUrl ?? (await Linking.getInitialURL()) ?? getInitialNotificationUrl();
      },
      subscribe: (listener: (url: string) => void) => {
        const urlSubscription = Linking.addEventListener("url", ({ url }) => listener(url));
        const unsubscribeNotifications = subscribeToNotificationOpens(listener);
        return () => {
          urlSubscription.remove();
          unsubscribeNotifications();
        };
      },
    }),
    [prefix],
  );

  const navigateHome = useCallback(() => {
    const returnRoute = useSessionStore.getState().returnRoute;
    setReturnRoute(undefined);

    if (!returnRoute) {
      navigationRef.resetRoot({
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      });
      return;
    }

    if (
      FEATURE_FLAGS.reviewCreationEnabled &&
      (returnRoute === "Create" ||
        (typeof returnRoute === "object" &&
          returnRoute?.name === "MainTabs" &&
          returnRoute.params?.screen === "Create"))
    ) {
      navigationRef.resetRoot({
        index: 1,
        routes: [
          { name: "MainTabs", params: { screen: "Reviews" } },
          { name: "ReviewStack", params: { screen: "ReviewMain" } },
        ],
      });
      return;
    }

    if (typeof returnRoute === "string") {
      if (isMainTabRouteName(returnRoute) && isReleaseRouteAvailable(returnRoute)) {
        navigationRef.resetRoot({
          index: 0,
          routes: [{ name: "MainTabs", params: { screen: returnRoute } }],
        });
      } else if (isRootRouteName(returnRoute) && isReleaseRouteAvailable(returnRoute)) {
        navigationRef.resetRoot({
          index: 1,
          routes: [{ name: "MainTabs", params: { screen: "Home" } }, { name: returnRoute }],
        });
      } else {
        navigationRef.resetRoot({
          index: 0,
          routes: [{ name: "MainTabs", params: { screen: "Home" } }],
        });
      }
    } else if (returnRoute.name === "MainTabs") {
      // A tab return route is a tab switch, not a second MainTabs on the stack.
      const params = returnRoute.params as { screen?: unknown } | undefined;
      navigationRef.resetRoot({
        index: 0,
        routes: [{ name: "MainTabs", params: { ...params, screen: getMainTabScreen({ params }) } }],
      });
    } else if (isRootRouteName(returnRoute.name) && isReleaseRouteAvailable(returnRoute.name)) {
      navigationRef.resetRoot({
        index: 1,
        routes: [
          { name: "MainTabs", params: { screen: "Home" } },
          { name: returnRoute.name, params: returnRoute.params },
        ],
      });
    } else {
      navigationRef.resetRoot({
        index: 0,
        routes: [{ name: "MainTabs", params: { screen: "Home" } }],
      });
    }
  }, [setReturnRoute]);

  useAccountDeletionGracePrompt(() => {
    if (!navigationRef.isReady()) return;
    navigationRef.resetRoot({
      index: 0,
      routes: [{ name: "AuthStack", params: { screen: "Login" } }],
    });
  });

  // A deep link or tapped notification opens past Splash, so no launch route decides a remembered
  // Merchant mode: the app opens where the link points (customer mode) and forgets it.
  useEffect(() => {
    if (launchSkippedSplash && merchantModeRestore !== "none") {
      dismissMerchantModeRestore();
    }
  }, [dismissMerchantModeRestore, launchSkippedSplash, merchantModeRestore]);

  useEffect(() => {
    if (sessionExpired && navigationRef.isReady()) {
      // Keep the user's place (a dish, the composer) so the next sign-in returns there.
      // The app is sign-in only, so an expired session goes to Login, which says why.
      setReturnRoute(getActiveReturnRoute() ?? "Home");
      navigationRef.navigate("AuthStack", { screen: "Login" });
    }
  }, [sessionExpired, setReturnRoute]);

  useEffect(() => {
    if (!navigationRef.isReady()) {
      return;
    }
    if (!isAuthReady) {
      return;
    }
    // Keep a signed-in user on the reset form while a recovery update is running.
    if (passwordRecoveryInProgress) {
      return;
    }

    const rootState = navigationRef.getRootState();
    const currentTopRoute = rootState?.routes[rootState.index]?.name;
    if (
      isDeveloperLauncherAvailable &&
      currentTopRoute === "DeveloperLauncher" &&
      isAuthenticated &&
      hasCompletedOnboarding &&
      authDataSource === "supabase" &&
      !isDeveloperMode &&
      !isMerchantMode
    ) {
      // Same launch rule as Splash: a remembered Merchant mode reopens the Merchant Centre.
      if (merchantModeRestore === "checking") return;
      if (merchantModeRestore === "restore") {
        navigationRef.resetRoot({
          index: 0,
          routes: [{ name: "MerchantTabs", params: { screen: "Dashboard" } }],
        });
        return;
      }
      navigateHome();
      return;
    }

    if (currentTopRoute === "AuthStack") {
      // The recovery code exchange signs the user in mid-reset; stay on the reset flow.
      if (passwordRecoveryInProgress) {
        return;
      }
      if (isAuthenticated && !hasCompletedOnboarding) {
        navigationRef.resetRoot({
          index: 0,
          routes: [onboardingEntryRoute()],
        });
        return;
      }

      if (isAuthenticated && hasCompletedOnboarding) {
        navigateHome();
      }
    }

    if (
      currentTopRoute === "OnboardingStack" &&
      hasCompletedOnboarding &&
      !onboardingReplayActive
    ) {
      if (isAuthenticated) {
        navigateHome();
      } else {
        navigationRef.resetRoot({
          index: 0,
          routes: [{ name: "AuthStack", params: { screen: "Login" } }],
        });
      }
    }
  }, [
    hasCompletedOnboarding,
    onboardingReplayActive,
    authDataSource,
    isAuthenticated,
    isAuthReady,
    isDeveloperMode,
    isMerchantMode,
    merchantModeRestore,
    navigateHome,
    passwordRecoveryInProgress,
  ]);

  const protectGuestRoute = useCallback(() => {
    if (!navigationRef.isReady()) return;
    const session = useSessionStore.getState();
    if (!session.isAuthReady || session.isAuthenticated) return;
    const rootState = navigationRef.getRootState();
    const activeRoute = rootState?.routes[rootState.index];
    if (!activeRoute || !isAuthRequiredRoute(activeRoute)) return;
    const pending =
      activeRoute.name === "MainTabs" ? getMainTabScreen(activeRoute) : toPendingRoute(activeRoute);
    setReturnRoute(pending);
    if (activeRoute.name !== "AuthStack") {
      // Reset onto MainTabs -> AuthStack/Login so tapping Back lands safely on Discover rather
      // than popping back onto the protected route in an infinite guard loop.
      navigationRef.resetRoot({
        index: 1,
        routes: [{ name: "MainTabs" }, { name: "AuthStack", params: { screen: "Login" } }],
      });
    }
  }, [setReturnRoute]);

  useEffect(() => protectGuestRoute(), [isAuthenticated, isAuthReady, protectGuestRoute]);

  return (
    <>
      <NavigationContainer
        ref={navigationRef}
        theme={theme}
        linking={linking}
        onReady={() => {
          trackScreen(navigationRef.getRootState());
          const launchRoute = navigationRef.getRootState()?.routes[0]?.name;
          if (launchRoute !== "Splash" && launchRoute !== "DeveloperLauncher") {
            setLaunchSkippedSplash(true);
          }
        }}
        onStateChange={(state) => {
          protectGuestRoute();
          trackScreen(state);
          resetScrollBack();
        }}
      >
        <RootStack.Navigator
          id="Root"
          initialRouteName={
            isDeveloperLauncherAvailable && !isGuestBrowsing ? "DeveloperLauncher" : "Splash"
          }
          screenOptions={{ headerShown: false }}
        >
          {isDeveloperLauncherAvailable ? (
            <RootStack.Screen getComponent={loadDeveloperLauncherScreen} name="DeveloperLauncher" />
          ) : null}
          <RootStack.Screen component={SplashScreen} name="Splash" />
          <RootStack.Screen component={AuthStack} name="AuthStack" />
          <RootStack.Screen component={OnboardingStack} name="OnboardingStack" />
          <RootStack.Screen component={SwipeableTabNavigator} name="MainTabs" />
          {/* Search home animates its own entry; the results and browse grids use the default push. */}
          <RootStack.Screen
            getComponent={loadDishSearchScreen}
            name="SearchHome"
            options={{ animation: "none" }}
          />
          <RootStack.Screen getComponent={loadSearchResultsScreen} name="SearchResults" />
          <RootStack.Screen getComponent={loadBrowseDishesScreen} name="BrowseDishes" />
          <RootStack.Screen getComponent={loadFoodStylesScreen} name="FoodStyles" />
          <RootStack.Screen getComponent={loadBrowseStallsScreen} name="BrowseStalls" />
          {FEATURE_FLAGS.mapEnabled ? (
            <>
              <RootStack.Screen
                getComponent={loadHomeMapScreen}
                name="DiscoverMap"
                options={{ gestureEnabled: false }}
              />
              <RootStack.Screen getComponent={loadMapZoomedInScreen} name="MapZoomedIn" />
            </>
          ) : null}
          {FEATURE_FLAGS.postCreationEnabled ? (
            <RootStack.Screen component={LegacyAddDishRoute} name="Post" />
          ) : null}
          <RootStack.Screen getComponent={loadEditProfileScreen} name="EditProfile" />
          <RootStack.Screen getComponent={loadChangePasswordScreen} name="ChangePassword" />
          {FEATURE_FLAGS.favouritesEnabled ? (
            <RootStack.Screen getComponent={loadFavouritesScreen} name="Favourites" />
          ) : null}
          {FEATURE_FLAGS.reviewCreationEnabled ? (
            <RootStack.Screen getComponent={loadReviewHistoryScreen} name="ReviewHistory" />
          ) : null}
          <RootStack.Screen getComponent={loadSettingsScreen} name="Settings" />
          {/* Reviewer profiles stay reachable from reviews and follower lists. */}
          <RootStack.Screen component={UserProfileScreen} name="UserProfile" />
          <RootStack.Screen getComponent={loadDishDetailScreenV2} name="DishDetail" />
          <RootStack.Screen getComponent={loadDishReviewsScreen} name="DishReviews" />
          <RootStack.Screen getComponent={loadAdaptiveTasteQuizScreen} name="AdaptiveTasteQuiz" />
          <RootStack.Screen getComponent={loadHandleLinkScreen} name="HandleLink" />
          {FEATURE_FLAGS.reviewCreationEnabled ? (
            <RootStack.Screen getComponent={loadReviewsScreen} name="Reviews" />
          ) : null}
          <RootStack.Screen getComponent={loadStallDetailScreen} name="StallDetail" />
          <RootStack.Screen
            getComponent={loadStallVisitedScreen}
            name="StallVisited"
            options={{
              // The sheet is the app's own DismissibleSheet over this transparent route: the
              // system formSheet it replaced came up empty on iOS.
              presentation: "transparentModal",
              animation: "fade",
              headerShown: false,
              contentStyle: { backgroundColor: "transparent" },
            }}
          />
          <RootStack.Screen getComponent={loadReportProblemScreen} name="ReportProblem" />
          <RootStack.Screen
            getComponent={loadSuggestOpeningHoursScreen}
            name="SuggestOpeningHours"
          />
          <RootStack.Screen getComponent={loadSuggestDishScreen} name="SuggestDish" />
          {FEATURE_FLAGS.merchantClaimCtaEnabled ? (
            <RootStack.Screen
              getComponent={loadMerchantClaimExplainerScreen}
              name="MerchantClaimExplainer"
              options={{
                presentation: "transparentModal",
                animation: "fade",
                contentStyle: { backgroundColor: "transparent" },
              }}
            />
          ) : null}
          {FEATURE_FLAGS.reviewCreationEnabled ? (
            <RootStack.Screen getComponent={loadReviewStack} name="ReviewStack" />
          ) : null}
          {FEATURE_FLAGS.hungryWheelEnabled ? (
            <RootStack.Screen getComponent={loadWheelStack} name="WheelStack" />
          ) : null}
          {FEATURE_FLAGS.activityEnabled ? (
            <>
              <RootStack.Screen getComponent={loadActivityInboxScreen} name="ActivityInbox" />
              <RootStack.Screen
                getComponent={loadActivityPostDetailScreen}
                name="ActivityPostDetail"
              />
            </>
          ) : null}
          {FEATURE_FLAGS.reviewCreationEnabled ? (
            <RootStack.Screen getComponent={loadReviewDetailScreen} name="ReviewDetail" />
          ) : null}
          <RootStack.Screen getComponent={loadFollowRequestsScreen} name="FollowRequests" />
          {FEATURE_FLAGS.foodPortfolioEnabled ? (
            <RootStack.Screen getComponent={loadFollowingFeedScreen} name="FollowingFeed" />
          ) : null}
          {FEATURE_FLAGS.foodPortfolioEnabled ? (
            <RootStack.Screen getComponent={loadLeaderboardScreen} name="Leaderboard" />
          ) : null}
          <RootStack.Screen getComponent={loadTastePaletteScreen} name="TastePalette" />
          <RootStack.Screen
            getComponent={loadMascotCustomisationScreen}
            name="MascotCustomisation"
          />
          <RootStack.Screen getComponent={loadTasteCompareScreen} name="TasteCompare" />
          <RootStack.Screen getComponent={loadBlockedAndHiddenScreen} name="BlockedAndHidden" />
          {FEATURE_FLAGS.foodPortfolioEnabled && FEATURE_FLAGS.followConnectionsEnabled ? (
            <RootStack.Screen getComponent={loadPlacePeopleScreen} name="PlacePeople" />
          ) : null}
          {FEATURE_FLAGS.foodPortfolioEnabled ? (
            <>
              <RootStack.Screen getComponent={loadFoodRankingScreen} name="FoodRanking" />
              <RootStack.Screen getComponent={loadRankFoodScreen} name="RankFood" />
              <RootStack.Screen getComponent={loadRankingStyleScreen} name="RankingStyle" />
            </>
          ) : null}
          <RootStack.Screen getComponent={loadUserFollowersScreen} name="UserFollowers" />
          <RootStack.Screen getComponent={loadUserFollowingScreen} name="UserFollowing" />
          {FEATURE_FLAGS.craveEnabled ? (
            <RootStack.Screen getComponent={loadCraveScreen} name="Crave" />
          ) : null}
          {/* Music is never saved with a review: prototype builds only. */}
          {FEATURE_FLAGS.prototypeRoutesEnabled ? (
            <RootStack.Screen getComponent={loadMusicSelectionScreen} name="MusicSelection" />
          ) : null}
          <RootStack.Screen getComponent={loadDecideForMeQuizScreen} name="DecideForMeQuiz" />
          <RootStack.Screen getComponent={loadDecideForMeResultScreen} name="DecideForMeResult" />
          <RootStack.Screen getComponent={loadOfflineStateScreen} name="Offline" />
          <RootStack.Screen getComponent={loadNotFoundScreen} name="NotFound" />
          {FEATURE_FLAGS.portfoliosEnabled ? (
            <>
              <RootStack.Screen getComponent={loadPortfolioDetailScreen} name="PortfolioDetail" />
              <RootStack.Screen getComponent={loadPortfolioCreateScreen} name="PortfolioCreate" />
              <RootStack.Screen getComponent={loadPortfolioEditScreen} name="PortfolioEdit" />
              <RootStack.Screen
                getComponent={loadPortfolioItemPickerScreen}
                name="PortfolioItemPicker"
              />
              <RootStack.Screen
                getComponent={loadPortfolioCollaboratorsScreen}
                name="PortfolioCollaborators"
              />
            </>
          ) : null}
          {FEATURE_FLAGS.hungryPlusPaywallEnabled ? (
            <RootStack.Screen
              getComponent={loadHungryPlusPaywallScreen}
              name="HungryPlusPaywall"
              options={{
                presentation: "fullScreenModal",
                animation: "slide_from_bottom",
              }}
            />
          ) : null}
          {!FEATURE_FLAGS.release01CoreOnly ? (
            <RootStack.Screen getComponent={loadQuickBitesScreen} name="QuickBites" />
          ) : null}
          {FEATURE_FLAGS.prototypeRoutesEnabled ? (
            <>
              <RootStack.Screen getComponent={loadDesignGalleryScreen} name="DesignGallery" />
              <RootStack.Screen
                getComponent={loadPostComposerScreenV2}
                name="PostComposerV2"
                options={{ gestureEnabled: false }}
              />
            </>
          ) : null}
          {FEATURE_FLAGS.merchantCentreEnabled ? (
            <RootStack.Screen getComponent={loadMerchantTabs} name="MerchantTabs" />
          ) : null}
          {FEATURE_FLAGS.storiesEnabled ? (
            <>
              <RootStack.Screen
                getComponent={loadStoryViewerScreen}
                name="StoryViewer"
                options={{ presentation: "fullScreenModal", animation: "fade" }}
              />
              <RootStack.Screen
                getComponent={loadAddStoryScreen}
                name="AddStory"
                options={{ presentation: "modal" }}
              />
            </>
          ) : null}
          {FEATURE_FLAGS.passportEnabled ? (
            <RootStack.Screen getComponent={loadPassportScreen} name="PassportScreen" />
          ) : null}
          <RootStack.Screen getComponent={loadWeeklyRecap} name="WeeklyRecap" />
          {FEATURE_FLAGS.gamificationEnabled ? (
            <RootStack.Screen getComponent={loadMissionsScreen} name="MissionsScreen" />
          ) : null}
          {FEATURE_FLAGS.portfoliosEnabled ? (
            <RootStack.Screen
              getComponent={loadPortfolioPublicViewScreen}
              name="PortfolioPublicView"
            />
          ) : null}
          {FEATURE_FLAGS.prototypeRoutesEnabled ? (
            <>
              <RootStack.Screen
                getComponent={loadAdminPortfolioFlagsScreen}
                name="AdminPortfolioFlags"
              />
            </>
          ) : null}
        </RootStack.Navigator>
      </NavigationContainer>
      {FEATURE_FLAGS.reviewCreationEnabled ? (
        <ReviewSuccessModalHost
          onOpenHistory={() => navigationRef.navigate("ReviewHistory")}
          onOpenReview={(reviewId) => navigationRef.navigate("ReviewDetail", { reviewId })}
          onRankFood={(foodType) => navigationRef.navigate("RankFood", { foodType })}
        />
      ) : null}
      <FloatingToast />
      <CredEarnedToastHost />
      {FEATURE_FLAGS.foodPortfolioEnabled ? (
        <PointsScoreBar onOpenLeaderboard={() => navigationRef.navigate("Leaderboard")} />
      ) : null}
      <StampMomentHostMount onOpenPassport={() => navigationRef.navigate("PassportScreen")} />
      <CostumeUnlockModal onOpenWardrobe={() => navigationRef.navigate("MascotCustomisation")} />
    </>
  );
}
