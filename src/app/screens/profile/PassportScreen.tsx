/**
 * PassportScreen — branded Hungry Passport progress and stamp collection.
 */

import { AccessibilityInfo, Pressable, View, useWindowDimensions } from "react-native";
import { Award, ChevronRight, Flag, Star } from "@/components/ui/appSymbolIcons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import * as Haptics from "@/lib/haptics";
import { playMilestoneSound } from "@/lib/sounds";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { ProfileScreenShell } from "@/app/screens/profile/ProfileScreenShell";
import { AchievementsSection } from "@/components/gamification/AchievementsSection";
import { PassportPageFlip } from "@/components/gamification/PassportPageFlip";
import { HeritageStampTile } from "@/components/gamification/HeritageStampTile";
import { PassportStampCard } from "@/components/gamification/PassportStampCard";
import { StampDetailPanel } from "@/components/gamification/StampDetailPanel";
import { WeeklyGoalCard } from "@/components/gamification/WeeklyGoalCard";
import { MissionBanner } from "@/components/gamification/MissionBanner";
import { AppText, EmptyState, InfoPopup, NumericText } from "@/components/ui";
import {
  ALL_PASSPORT_CATEGORIES,
  PASSPORT_STAMP_DEFINITIONS,
  createPassportCelebrateMarker,
  getEarnedPassportStamps,
  getNewlyEarnedUncelebratedStamp,
  getNextPassportStamp,
} from "@/constants/passportConfig";
import { computeAchievements } from "@/features/achievements/achievements";
import { useAchievementInput } from "@/features/achievements/useAchievementInput";
import { claimPassportMoments } from "@/features/passport/serverMoments";
import { getHungryService } from "@/lib/services/serviceProvider";
import { buildStampHistory } from "@/features/passport/stampHistory";
import { useWeeklyGoal, useWeeklyStreak } from "@/features/passport/useWeeklyGoal";
import { milestoneReachedThisWeek } from "@/features/passport/weeklyGoal";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { trackPassportViewed } from "@/lib/analytics/gamificationEvents";
import { triedStallMatchesCategory, usePassportStore } from "@/store/usePassportStore";
import { useSavedViewStore } from "@/store/useSavedViewStore";
import { useStallInteractionStore } from "@/store/useStallInteractionStore";
import { useHungryTheme } from "@/theme";
import type { PassportContributionStats, PassportProgressEvent } from "@/types/domain";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useBoardRank } from "@/features/leaderboard/boardRanks";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useMissionStore } from "@/store/useMissionStore";

type Props = NativeStackScreenProps<RootStackParamList, "PassportScreen">;

const CONTRIBUTION_EVENT_LABELS: Record<PassportProgressEvent["eventType"], string> = {
  dish_tried: "Tried a dish",
  stall_visited: "Visited a stall",
  stall_submitted: "Submitted a stall",
  review_posted: "Posted a review",
  photo_posted: "Added a photo",
  portfolio_item_added: "Added to a portfolio",
  public_portfolio_published: "Published a portfolio",
  trail_completed: "Completed a trail",
};

function formatContributionDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Recently";
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const LAUNCH_ZONE_STAMP_PLACES = [
  { slug: "jurong-west-hawker-centre", name: "Jurong West Hawker Centre" },
  { slug: "pioneer-mall", name: "Pioneer Mall" },
  { slug: "block-651", name: "Kimly Coffeeshop (Blk 651)" },
] as const;

const LAUNCH_ZONE_THRESHOLDS = [1, 3, 5] as const;

const PASSPORT_RANKS = [
  { min: 0, title: "New Taster" },
  { min: 1, title: "Hawker Explorer" },
  { min: 5, title: "Food Trailblazer" },
  { min: 12, title: "Master Foodie" },
  { min: 25, title: "Hawker Legend" },
] as const;

/** The hero's rank title for a stamp count. */
export function passportRankTitle(stamps: number): string {
  return [...PASSPORT_RANKS].reverse().find((rank) => stamps >= rank.min)?.title ?? "New Taster";
}

/** "Level 1" for no stamps, then one level per rank reached. */
export function passportLevelLabel(stamps: number): string {
  return `Level ${PASSPORT_RANKS.filter((rank) => stamps >= rank.min).length}`;
}

export function PassportScreen({ navigation }: Props) {
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const { width: screenWidth } = useWindowDimensions();
  // Three stamps per row inside the screen's spacing[4] gutters.
  const stampTileWidth = (screenWidth - spacing[4] * 2 - spacing[2] * 2) / 3;
  const progressMap = usePassportStore((s) => s.progressMap);
  const celebratedStampIds = usePassportStore((s) => s.celebratedStampIds);
  // Celebrated ids load asynchronously; celebrating before then would replay old stamps.
  const [passportHydrated, setPassportHydrated] = useState(() =>
    usePassportStore.persist.hasHydrated(),
  );
  const computeProgress = usePassportStore((s) => s.computeProgress);
  const markStampCelebrated = usePassportStore((s) => s.markStampCelebrated);
  const loadPassportStamps = usePassportStore((s) => s.loadStamps);
  const loadPassportEvents = usePassportStore((s) => s.loadEvents);
  const passportStamps = usePassportStore((s) => s.stamps);
  const passportEvents = usePassportStore((s) => s.events);
  const stallInteractions = useStallInteractionStore((state) => state.interactions);
  const celebratedGoalWeeks = usePassportStore((s) => s.celebratedGoalWeeks);
  const markGoalWeekCelebrated = usePassportStore((s) => s.markGoalWeekCelebrated);
  const achievementInput = useAchievementInput();
  const achievements = useMemo(() => computeAchievements(achievementInput), [achievementInput]);
  // Stamps and points meet here: the weekly board is one tap from the Passport.
  const isSignedIn = useSessionStore((state) => state.isAuthenticated);
  const profileId = useProfileStore((state) => state.profile.id);
  const loadMissions = useMissionStore((state) => state.loadMissions);
  const showMissions =
    FEATURE_FLAGS.gamificationEnabled && isSignedIn && profileId !== "guest-user";
  const boardOn = FEATURE_FLAGS.foodPortfolioEnabled && isSignedIn;
  const boardRank = useBoardRank(profileId, true, boardOn);
  const boardRankText =
    boardRank.state === "loaded" && boardRank.rank ? `#${boardRank.rank}` : "Join in";
  const [reduceMotion, setReduceMotion] = useState(false);
  const [celebratingStampId, setCelebratingStampId] = useState<string | null>(null);
  // The stamp just earned stays on screen as a card until the diner dismisses it.
  const [unlockedStampId, setUnlockedStampId] = useState<string | null>(null);
  const [celebratingGoal, setCelebratingGoal] = useState(false);
  // The Heritage stamp whose details are open, if any.
  const [openStampCategoryId, setOpenStampCategoryId] = useState<string | null>(null);
  const stallFacts = usePassportStore((s) => s.stallFacts);
  const [zoneVisits, setZoneVisits] = useState<Record<string, number> | null>(null);
  const [zoneCelebration, setZoneCelebration] = useState<string | null>(null);

  const triedStallIds = useMemo(
    () =>
      Object.values(stallInteractions)
        .filter((interaction) => interaction.isTried)
        .map((interaction) => interaction.stallId),
    [stallInteractions],
  );

  const weeklyGoal = useWeeklyGoal();
  const weeklyStreak = useWeeklyStreak();

  const earnedStamps = useMemo(() => getEarnedPassportStamps(progressMap), [progressMap]);
  const nextStamp = useMemo(() => getNextPassportStamp(progressMap), [progressMap]);
  const contributionStats = useMemo(
    () => usePassportStore.getState().getPortfolioContributionStats(),
    [passportEvents, passportStamps],
  );
  const celebrateMarker = useMemo(
    () =>
      createPassportCelebrateMarker(
        getNewlyEarnedUncelebratedStamp(progressMap, celebratedStampIds),
      ),
    [progressMap, celebratedStampIds],
  );

  useEffect(() => {
    if (passportHydrated) return;
    if (usePassportStore.persist.hasHydrated()) {
      setPassportHydrated(true);
      return;
    }
    return usePassportStore.persist.onFinishHydration(() => setPassportHydrated(true));
  }, [passportHydrated]);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    computeProgress(triedStallIds);
  }, [computeProgress, triedStallIds]);

  useEffect(() => {
    trackPassportViewed("profile");
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!showMissions) return;
      void loadMissions(profileId).catch((error: unknown) =>
        reportError(error, { screen: "Passport", action: "load_missions" }),
      );
    }, [loadMissions, profileId, showMissions]),
  );

  useFocusEffect(
    useCallback(() => {
      void Promise.all([loadPassportStamps(), loadPassportEvents()]).catch((error) =>
        reportError(error, { screen: "Passport", action: "load_passport" }),
      );
    }, [loadPassportEvents, loadPassportStamps]),
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const load = getHungryService().passport.getLaunchZoneVisits;
      if (!boardOn || !load) return;
      void load()
        .then(async (counts) => {
          if (!active) return;
          setZoneVisits(counts);
          const unlocked = LAUNCH_ZONE_STAMP_PLACES.flatMap(({ slug, name }) =>
            LAUNCH_ZONE_THRESHOLDS.filter((tier) => (counts[slug] ?? 0) >= tier).map((tier) => ({
              id: `stamp:${slug}-${tier}`,
              name,
              tier,
            })),
          );
          if (unlocked.length === 0) return;
          const claims = await claimPassportMoments(
            profileId,
            unlocked.map(({ id }) => id),
          );
          if (!active || !claims?.size) return;
          const latest = unlocked
            .slice()
            .reverse()
            .find(({ id }) => claims.has(id));
          if (latest) {
            const label = `${latest.name}: ${latest.tier} verified ${latest.tier === 1 ? "stall" : "stalls"}`;
            setZoneCelebration(label);
            AccessibilityInfo.announceForAccessibility(`Passport stamp earned. ${label}`);
          }
        })
        .catch((error) => reportError(error, { screen: "Passport", action: "load_zone_stamps" }));
      return () => {
        active = false;
      };
    }, [boardOn, profileId]),
  );

  const totalStamps = earnedStamps.length;
  const stampPreview = ALL_PASSPORT_CATEGORIES.map((category) => {
    const earned = earnedStamps.filter((stamp) => stamp.categoryId === category.id);
    return {
      category,
      stamp:
        earned.at(-1) ??
        PASSPORT_STAMP_DEFINITIONS.find(
          (stamp) => stamp.categoryId === category.id && stamp.index === 0,
        ),
      earned: earned.length > 0,
    };
  }).filter((item) => item.stamp !== undefined);

  const openCategory = openStampCategoryId
    ? ALL_PASSPORT_CATEGORIES.find((category) => category.id === openStampCategoryId)
    : undefined;
  const openHistory = useMemo(() => {
    if (!openCategory) return null;
    return buildStampHistory({
      category: openCategory,
      stamps: PASSPORT_STAMP_DEFINITIONS,
      triedStalls: Object.values(stallInteractions)
        .filter((interaction) => interaction.isTried)
        .map((interaction) => ({ stallId: interaction.stallId, triedAt: interaction.triedAt })),
      matches: (stallId) => triedStallMatchesCategory(stallId, openCategory.matchTag, stallFacts),
      nameOf: (stallId) => stallFacts[stallId]?.name,
    });
  }, [openCategory, stallFacts, stallInteractions]);
  // Three tiles to a row; an open stamp's details sit full width under its row.
  const stampRows = useMemo(() => {
    const rows: (typeof stampPreview)[] = [];
    for (let index = 0; index < stampPreview.length; index += 3) {
      rows.push(stampPreview.slice(index, index + 3));
    }
    return rows;
  }, [stampPreview]);

  // Mark the stamp celebrated as soon as the celebration starts, so it never re-fires;
  // the visual flag is local state cleared by its own timer below.
  useEffect(() => {
    if (!passportHydrated || !celebrateMarker?.shouldCelebrate) return;

    const { stampId, title } = celebrateMarker;
    const claimId = `stamp:${stampId}`;
    const owner = profileId;
    void claimPassportMoments(owner, [claimId]).then((claims) => {
      if (!claims || useProfileStore.getState().profile.id !== owner) return;
      markStampCelebrated(stampId);
      if (!claims.has(claimId)) return;
      setCelebratingStampId(stampId);
      setUnlockedStampId(stampId);
      AccessibilityInfo.announceForAccessibility(`Passport stamp earned: ${title}`);
      if (!reduceMotion) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    });
  }, [celebrateMarker, markStampCelebrated, passportHydrated, profileId, reduceMotion]);

  // Celebrate this week's goal once, the first time the Passport sees it met.
  useEffect(() => {
    if (!passportHydrated || !weeklyGoal.completed || celebratedGoalWeeks[weeklyGoal.weekKey]) {
      return;
    }

    markGoalWeekCelebrated(weeklyGoal.weekKey);
    setCelebratingGoal(true);
    const milestone = milestoneReachedThisWeek(weeklyGoal);
    trackAnalyticsEvent("weekly_goal_completed", {
      week: weeklyGoal.weekKey,
      count: weeklyGoal.count,
      weeks_completed: weeklyGoal.weeksCompleted,
      ...(milestone ? { milestone: milestone.title } : {}),
    });
    AccessibilityInfo.announceForAccessibility(
      milestone ? `Weekly goal complete. ${milestone.title}!` : "Weekly goal complete!",
    );
    if (!reduceMotion) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [celebratedGoalWeeks, markGoalWeekCelebrated, passportHydrated, reduceMotion, weeklyGoal]);

  // A streak milestone (2, 4, 8, 12, 26, 52 weeks) is marked once, the week it is reached.
  const streakMilestone = weeklyStreak.milestoneReached;
  useEffect(() => {
    if (!passportHydrated || !streakMilestone) return;
    const key = `streak:${weeklyGoal.weekKey}`;
    if (celebratedGoalWeeks[key]) return;
    markGoalWeekCelebrated(key);
    trackAnalyticsEvent("weekly_streak_milestone", { weeks: streakMilestone });
    AccessibilityInfo.announceForAccessibility(`${streakMilestone}-week streak!`);
    Haptics.successHaptic();
    playMilestoneSound("streak");
  }, [
    celebratedGoalWeeks,
    markGoalWeekCelebrated,
    passportHydrated,
    streakMilestone,
    weeklyGoal.weekKey,
  ]);

  useEffect(() => {
    if (!celebratingGoal) return;
    const timeout = setTimeout(() => setCelebratingGoal(false), reduceMotion ? 300 : 1600);
    return () => clearTimeout(timeout);
  }, [celebratingGoal, reduceMotion]);

  useEffect(() => {
    if (!celebratingStampId) return;
    const timeout = setTimeout(() => setCelebratingStampId(null), reduceMotion ? 300 : 1400);
    return () => clearTimeout(timeout);
  }, [celebratingStampId, reduceMotion]);

  const unlockedStamp = unlockedStampId
    ? earnedStamps.find((stamp) => stamp.id === unlockedStampId)
    : undefined;
  const unlockedCategory = unlockedStamp
    ? ALL_PASSPORT_CATEGORIES.find((category) => category.id === unlockedStamp.categoryId)
    : undefined;

  const nextStampSection = nextStamp ? (
    <View style={{ gap: spacing[2] }} testID="passport-next-stamp">
      <AppText variant="h3">
        {earnedStamps.length === 0 ? "Your first stamp" : "Next stamp"}
      </AppText>
      <PassportStampCard
        category={nextStamp.category}
        nextStamp={nextStamp}
        triedInCategory={progressMap[nextStamp.category.id]?.triedCount ?? 0}
        reduceMotion={reduceMotion}
        stamp={nextStamp.stamp}
      />
    </View>
  ) : null;

  return (
    <ProfileScreenShell title="Passport">
      <View style={{ gap: spacing[5] }}>
        {unlockedStamp && unlockedCategory ? (
          <View testID="passport-unlock-card" style={{ gap: spacing[2] }}>
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <AppText variant="h3">New stamp</AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss new stamp"
                hitSlop={8}
                onPress={() => setUnlockedStampId(null)}
              >
                <AppText variant="bodySmallBold" style={{ color: palette.orangeText }}>
                  Got it
                </AppText>
              </Pressable>
            </View>
            <PassportStampCard
              category={unlockedCategory}
              stamp={unlockedStamp}
              earned
              celebrating
              reduceMotion={reduceMotion}
              triedInCategory={unlockedStamp.triedCount}
            />
          </View>
        ) : null}
        <PassportPageFlip
          pageKey={`${totalStamps}-${celebratingStampId ?? "idle"}`}
          reduceMotion={reduceMotion}
        >
          <View
            style={{
              backgroundColor: palette.passportCover,
              borderRadius: componentRadii.card,
              gap: spacing[4],
              overflow: "hidden",
              padding: spacing[5],
            }}
          >
            {/* Watermark star, like a passport seal */}
            <View pointerEvents="none" style={{ bottom: -36, position: "absolute", right: -28 }}>
              <AppSymbol name="star" fallback={Star} size={170} color={palette.inverseIndicator} />
            </View>
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[1.5] }}>
                <AppSymbol name="rosette" fallback={Award} size={16} color={palette.amber} />
                <AppText variant="micro" style={{ color: palette.amber, fontWeight: "700" }}>
                  HUNGRY PASSPORT
                </AppText>
              </View>
              <View
                style={{
                  backgroundColor: palette.inverseSurfaceSubtle,
                  borderRadius: radii.pill,
                  paddingHorizontal: spacing[2.5],
                  paddingVertical: spacing[0.5],
                }}
              >
                <AppText variant="micro" style={{ color: palette.textOnDark, fontWeight: "700" }}>
                  {passportLevelLabel(totalStamps)}
                </AppText>
              </View>
            </View>
            <View style={{ gap: spacing[1] }}>
              <AppText variant="h2" style={{ color: palette.textOnDark }}>
                Your Singapore food trail
              </AppText>
              <AppText variant="bodySmall" style={{ color: palette.inverseTextSecondary }}>
                Try stalls and share discoveries to collect stamps.
              </AppText>
            </View>
            <View
              style={{
                backgroundColor: palette.inverseSurfaceSubtle,
                borderRadius: radii.md,
                gap: spacing[2],
                padding: spacing[3],
              }}
            >
              <View
                style={{
                  alignItems: "baseline",
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <View style={{ alignItems: "baseline", flexDirection: "row" }}>
                  <NumericText
                    value={String(totalStamps)}
                    variant="displayBold"
                    style={{ color: palette.textOnDark }}
                  />
                  <AppText variant="h3" style={{ color: palette.inverseTextSecondary }}>
                    {` / ${PASSPORT_STAMP_DEFINITIONS.length} stamps`}
                  </AppText>
                </View>
                <AppText variant="bodySmallBold" style={{ color: palette.passportGold }}>
                  {passportRankTitle(totalStamps)}
                </AppText>
              </View>
              <View
                accessibilityLabel={`${totalStamps} of ${PASSPORT_STAMP_DEFINITIONS.length} stamps earned`}
                style={{
                  backgroundColor: palette.inverseIndicator,
                  borderRadius: radii.pill,
                  height: 4,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: palette.passportGold,
                    height: "100%",
                    width: `${(totalStamps / PASSPORT_STAMP_DEFINITIONS.length) * 100}%`,
                  }}
                />
              </View>
              <AppText variant="bodySmall" style={{ color: palette.inverseTextSecondary }}>
                {nextStamp
                  ? `${nextStamp.remainingCount} more to earn ${nextStamp.stamp.title}`
                  : "All available stamps collected"}
              </AppText>
            </View>
          </View>
        </PassportPageFlip>

        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          <AppSymbol name="flag" fallback={Flag} size={18} color={palette.orange} />
          <AppText variant="h2" style={{ flex: 1 }}>
            Active missions
          </AppText>
          <AppText variant="bodySmall" tone="muted">
            {weeklyGoal.completed ? "Done this week" : "1 in progress"}
          </AppText>
        </View>
        <WeeklyGoalCard
          progress={weeklyGoal}
          streak={weeklyStreak}
          celebrating={celebratingGoal}
          reduceMotion={reduceMotion}
        />
        {showMissions ? (
          <MissionBanner onPress={() => navigation.navigate("MissionsScreen")} />
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Visited stalls, ${achievementInput.stallsVisited}`}
          onPress={() => {
            // Saved > Stalls > Visited is a root screen, so this never builds the Profile tab
            // stack mid-transition (a cold Profile stack came up with Back going to Home, or blank).
            useSavedViewStore.getState().setStallTab("visited");
            navigation.navigate("Favourites", { section: "stalls" });
          }}
          style={{
            alignItems: "center",
            backgroundColor: palette.surface,
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderWidth: 1,
            flexDirection: "row",
            justifyContent: "space-between",
            minHeight: 56,
            paddingHorizontal: spacing[4],
          }}
        >
          <AppText variant="bodyBold">Visited stalls</AppText>
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
            <AppText tone="secondary" variant="bodySmall">
              {achievementInput.stallsVisited}
            </AppText>
            <AppSymbol
              name="chevron.right"
              fallback={ChevronRight}
              size={18}
              color={palette.textMuted}
            />
          </View>
        </Pressable>

        {boardOn ? (
          <Pressable
            testID="passport-leaderboard"
            accessibilityRole="button"
            accessibilityLabel={`Leaderboard, ${boardRankText}`}
            onPress={() => {
              trackAnalyticsEvent("leaderboard_opened", { source: "passport" });
              navigation.navigate("Leaderboard");
            }}
            style={{
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: componentRadii.card,
              borderWidth: 1,
              flexDirection: "row",
              justifyContent: "space-between",
              minHeight: 56,
              paddingHorizontal: spacing[4],
            }}
          >
            <AppText variant="bodyBold">Leaderboard</AppText>
            <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
              <AppText tone="secondary" variant="bodySmall">
                {boardRankText}
              </AppText>
              <AppSymbol
                name="chevron.right"
                fallback={ChevronRight}
                size={18}
                color={palette.textMuted}
              />
            </View>
          </Pressable>
        ) : null}

        {/* Before the first stamp, the one to aim for comes first instead of an empty page. */}
        {nextStamp && earnedStamps.length === 0 ? nextStampSection : null}
        {earnedStamps.length === 0 && !nextStamp ? (
          <EmptyState
            title="Nothing yet"
            body="Mark stalls as tried to earn your first passport stamp."
          />
        ) : null}

        <View style={{ gap: spacing[3] }}>
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
            <AppSymbol name="rosette" fallback={Award} size={18} color={palette.orange} />
            <AppText variant="h2">Heritage stamps ({totalStamps})</AppText>
          </View>
          <View style={{ gap: spacing[2] }}>
            {stampRows.map((row) => (
              <View key={row[0]?.category.id} style={{ flexDirection: "row", gap: spacing[2] }}>
                {row.map(({ category, stamp, earned }) =>
                  stamp ? (
                    <HeritageStampTile
                      key={category.id}
                      title={stamp.title}
                      subtitle={stamp.subtitle}
                      detail={`${progressMap[category.id]?.triedCount ?? 0} tried`}
                      earned={earned}
                      width={stampTileWidth}
                      categoryId={category.id}
                      level={stamp.index}
                      selected={category.id === openStampCategoryId}
                      onPress={() => {
                        void Haptics.selectionAsync();
                        setOpenStampCategoryId(category.id);
                      }}
                    />
                  ) : null,
                )}
              </View>
            ))}
          </View>
        </View>

        {/* A stamp's details open in a pop-up over the page, not a card pushed in below it. */}
        <InfoPopup
          visible={Boolean(openCategory && openHistory)}
          label={openCategory ? `${openCategory.name} stamp details` : "Stamp details"}
          onClose={() => setOpenStampCategoryId(null)}
        >
          {openCategory && openHistory ? (
            <StampDetailPanel
              category={openCategory}
              history={openHistory}
              onClose={() => setOpenStampCategoryId(null)}
              onOpenStall={(venueId) => {
                setOpenStampCategoryId(null);
                navigation.navigate("StallDetail", { venueId });
              }}
              onFindMore={() => {
                setOpenStampCategoryId(null);
                navigation.navigate("SearchResults", {
                  browseMode: "stalls",
                  initialQuery: openCategory.matchTag,
                });
              }}
              onPostDish={
                FEATURE_FLAGS.foodPortfolioEnabled
                  ? () => {
                      setOpenStampCategoryId(null);
                      navigation.navigate("Post");
                    }
                  : undefined
              }
            />
          ) : null}
        </InfoPopup>

        {zoneVisits !== null ? (
          <View style={{ gap: spacing[2] }} testID="passport-launch-zone">
            <AppText variant="h2">Jurong West stamps</AppText>
            <AppText variant="bodySmall" tone="secondary">
              Mark a stall visited with location on to earn stamps at 1, 3 and 5 stalls per place.
            </AppText>
            {LAUNCH_ZONE_STAMP_PLACES.map(({ slug, name }) => {
              const count = zoneVisits[slug] ?? 0;
              const earned = LAUNCH_ZONE_THRESHOLDS.filter((tier) => count >= tier).length;
              return (
                <View
                  key={slug}
                  accessible
                  accessibilityLabel={`${name}, ${earned} of 3 stamps earned, ${count} verified stalls`}
                  style={{
                    backgroundColor: palette.surface,
                    borderRadius: componentRadii.card,
                    gap: spacing[1],
                    padding: spacing[3],
                  }}
                >
                  <AppText variant="bodyBold">{name}</AppText>
                  <AppText variant="bodySmall" tone="secondary">
                    {earned}/3 stamps · {count} verified {count === 1 ? "stall" : "stalls"}
                  </AppText>
                </View>
              );
            })}
          </View>
        ) : null}
        <InfoPopup
          visible={zoneCelebration !== null}
          label="Passport stamp earned"
          onClose={() => setZoneCelebration(null)}
        >
          <AppText variant="h3">Passport stamp earned</AppText>
          <AppText variant="body">{zoneCelebration}</AppText>
        </InfoPopup>

        <AchievementsSection rows={achievements} />

        <PortfolioContributionPanel
          componentRadii={componentRadii}
          contributionStats={contributionStats}
          palette={palette}
          radii={radii}
          spacing={spacing}
        />

        {nextStamp && earnedStamps.length > 0 ? nextStampSection : null}
      </View>
    </ProfileScreenShell>
  );
}

function PortfolioContributionPanel({
  componentRadii,
  contributionStats,
  palette,
  radii,
  spacing,
}: {
  componentRadii: ReturnType<typeof useHungryTheme>["componentRadii"];
  contributionStats: PassportContributionStats;
  palette: ReturnType<typeof useHungryTheme>["palette"];
  radii: ReturnType<typeof useHungryTheme>["radii"];
  spacing: ReturnType<typeof useHungryTheme>["spacing"];
}) {
  const stats = [
    { label: "Stalls added", value: contributionStats.stallsSubmitted },
    { label: "Items", value: contributionStats.portfolioItemsAdded },
    { label: "Published", value: contributionStats.publicPortfoliosPublished },
    { label: "Trails", value: contributionStats.trailsCompleted },
  ];
  const hasRecentActivity = contributionStats.recentEvents.length > 0;

  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        gap: spacing[4],
        padding: spacing[4],
      }}
    >
      <View style={{ gap: spacing[1] }}>
        <AppText variant="h3">Portfolio contributions</AppText>
        <AppText tone="muted" variant="bodySmall">
          Public lists, trails, and ranked picks that help other diners discover where to eat.
        </AppText>
      </View>

      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        {stats.map((stat) => (
          <View
            key={stat.label}
            style={{
              backgroundColor: palette.orangeLight,
              borderColor: palette.orange,
              borderRadius: radii.lg,
              borderWidth: 1,
              flex: 1,
              gap: spacing[1],
              paddingHorizontal: spacing[3],
              paddingVertical: spacing[2],
            }}
          >
            <AppText style={{ color: palette.orangeDark }} variant="bodyBold">
              {stat.value}
            </AppText>
            <AppText tone="muted" variant="micro">
              {stat.label}
            </AppText>
          </View>
        ))}
      </View>

      <View style={{ gap: spacing[2] }}>
        <AppText variant="bodySmallBold">Recent contribution activity</AppText>
        {hasRecentActivity ? (
          contributionStats.recentEvents.map((event) => (
            <View
              key={event.id}
              style={{
                alignItems: "center",
                borderColor: palette.border,
                borderRadius: radii.md,
                borderWidth: 1,
                flexDirection: "row",
                justifyContent: "space-between",
                paddingHorizontal: spacing[3],
                paddingVertical: spacing[2],
              }}
            >
              <AppText variant="bodySmall">
                {CONTRIBUTION_EVENT_LABELS[event.eventType] ?? "Contribution recorded"}
              </AppText>
              <AppText tone="muted" variant="micro">
                {formatContributionDate(event.createdAt)}
              </AppText>
            </View>
          ))
        ) : (
          <View
            style={{
              backgroundColor: palette.bg,
              borderRadius: radii.md,
              padding: spacing[3],
            }}
          >
            <AppText tone="muted" variant="bodySmall">
              Add dishes or stalls to a portfolio, then publish a public list to build your
              contributor marks.
            </AppText>
          </View>
        )}
      </View>
    </View>
  );
}
