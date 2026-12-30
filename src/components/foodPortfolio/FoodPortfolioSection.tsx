import { useState } from "react";
import { Pressable, View } from "react-native";

import { ProfileGridSkeleton } from "@/app/screens/profile/ProfileGridSkeleton";
import {
  AppSymbol,
  AppText,
  Button,
  EmptyState,
  medalName,
  SegmentedControl,
  Skeleton,
} from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import {
  entryActionSheet,
  onlyMeQuestion,
  onlyMeToast,
  type LinkedReviewState,
  type PortfolioEntryAction,
} from "@/features/foodPortfolio/portfolioEntryActions";
import { FoodCard } from "@/components/foodRanking/FoodCard";
import { PostTile } from "@/components/foodRanking/PostTile";
import { FoodPortfolioShareSheet } from "@/components/foodPortfolio/FoodPortfolioShareSheet";
import { PortfolioEmptyIllustration } from "@/components/icons/food/SocialIllustrations";
import { portfolioCardPhotos, portfolioCardStatLine } from "@/features/foodPortfolio/shareCards";
import { useFoodPortfolio } from "@/features/foodPortfolio/useFoodPortfolio";
import { useFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { useBoardRank } from "@/features/leaderboard/boardRanks";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, PortfolioDiaryEntry } from "@/lib/services/types";
import { askChoice } from "@/store/useChoiceSheetStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";

type FoodPortfolioSectionProps = {
  userId: string;
  ownerName: string;
  isSelf: boolean;
  /** Root navigation: post detail, stall pages and the composer are root routes. */
  navigation: { navigate: (...args: any[]) => void };
  /** Bump to refetch (your own grid after posting or deleting). */
  reloadKey?: number;
};

type PortfolioTab = "diary" | "stalls";

/** Ranked foods shown on the profile; the rest are on the Food Portfolio page. */
const FOODS_ON_PROFILE = 3;

/** Whether the owner's entry has a review, which stays public when the entry goes Only me. */
async function readLinkedReview(postId: string): Promise<LinkedReviewState> {
  try {
    return (await getHungryService().foodPortfolio.getReviewForEntry(postId)) ? "linked" : "none";
  } catch (error) {
    reportError(error, { screen: "FoodPortfolio", action: "read_linked_review" });
    return "unknown";
  }
}

/** "1 dish", "2 dishes". */
export function dishWord(count: number): string {
  return count === 1 ? "dish" : "dishes";
}

/**
 * The Food Portfolio on a profile: the rank (which opens the Leaderboard), the foods this person
 * ranked with their medals, then the diary of every dish (a three-column grid) or the stalls they
 * came from. Yours adds Share, Add a dish, Only me entries (with a lock) and, under Edit, a sheet
 * on each entry: rank its food, or make it Only me.
 */
export function FoodPortfolioSection({
  userId,
  ownerName,
  isSelf,
  navigation,
  reloadKey = 0,
}: FoodPortfolioSectionProps) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const showToast = useUIStore((state) => state.showToast);
  const portfolio = useFoodPortfolio(userId, FEATURE_FLAGS.foodPortfolioEnabled, reloadKey);
  const rankings = useFoodRankings(userId, FEATURE_FLAGS.foodPortfolioEnabled);
  const [tab, setTab] = useState<PortfolioTab>("diary");
  const [isEditing, setIsEditing] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const boardRank = useBoardRank(
    userId,
    isSelf,
    FEATURE_FLAGS.foodPortfolioEnabled && isAuthenticated,
  );

  if (!FEATURE_FLAGS.foodPortfolioEnabled) return null;

  const { entries } = portfolio;
  const foods = rankings.data?.foods ?? [];
  // For the picture: an older read can still hold a dish that is Only me by now, so it is left out.
  const medalPosts =
    rankings.state === "loaded" ? foods.flatMap((food) => food.top.map((dish) => dish.post)) : [];
  const placeByPost = new Map(
    foods.flatMap((food) => food.top.map(({ place, post }) => [post.id, place] as const)),
  );
  const publicPosts = entries.filter((entry) => entry.visibility === "public").map((e) => e.post);
  /** The number after a tab's name; left out while it loads or after a failed read. */
  const diaryCount =
    portfolio.entriesState === "loaded" && entries.length > 0
      ? `${entries.length}${portfolio.hasMoreEntries ? "+" : ""}`
      : null;
  const stallCount =
    portfolio.stallsState === "loaded" && portfolio.stalls.length > 0
      ? String(portfolio.stalls.length)
      : null;

  const openPost = (post: Bite) => {
    trackAnalyticsEvent("profile_item_opened", { kind: "post", source: "food_portfolio_grid" });
    navigation.navigate("ActivityPostDetail", { postId: post.id });
  };
  const openLeaderboard = () => {
    trackAnalyticsEvent("leaderboard_opened", {
      source: isSelf ? "own_portfolio" : "portfolio",
    });
    navigation.navigate("Leaderboard");
  };
  const openComposer = () => {
    trackAnalyticsEvent("food_portfolio_post_tapped", { source: "portfolio" });
    navigation.navigate("Post");
  };

  const openFoods = (foodType?: string) => {
    trackAnalyticsEvent("food_ranking_opened", { source: isSelf ? "own_profile" : "profile" });
    navigation.navigate("FoodRanking", {
      userId,
      userName: ownerName,
      ...(foodType ? { foodType } : {}),
    });
  };

  const openEntryActions = async (entry: PortfolioDiaryEntry) => {
    const choice = (await askChoice(entryActionSheet(entry))) as PortfolioEntryAction | null;
    if (!choice) return;
    if (choice === "rank") {
      navigation.navigate("RankFood", { foodType: entry.dishFoodType?.trim() });
      return;
    }
    const review = choice === "private" ? await readLinkedReview(entry.post.id) : "none";
    if (review === "linked" && (await askChoice(onlyMeQuestion(entry))) !== "private") return;
    const done = await portfolio.setVisibility(entry, choice);
    showToast(
      !done
        ? { message: "Couldn't save that. Try again.", tone: "error" }
        : {
            message: choice === "private" ? onlyMeToast(review) : "This dish is public again.",
            tone: "success",
          },
    );
  };

  const rankLabel =
    boardRank.state === "loaded" && boardRank.rank
      ? `#${boardRank.rank}${boardRank.periodLabel === "all time" ? " all time" : ""}`
      : null;
  const hasPublicEntries = publicPosts.length > 0;

  // A full row runs edge to edge; one or two dishes sit in line with the page as rounded tiles.
  const isShortGrid = entries.length < 3;
  const grid = (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        marginHorizontal: isShortGrid ? -spacing[1] : -spacing[4],
      }}
      testID="food-portfolio-grid"
    >
      {entries.map((entry) => {
        const { post } = entry;
        const dishName = post.dishName || "dish";
        const onlyMe = entry.visibility === "private";
        // An Only me dish is in no ranking; an older read can still give it a place.
        const place = onlyMe ? undefined : placeByPost.get(post.id);
        const medal = place ? medalName(place) : undefined;
        const ownActions = isSelf ? () => void openEntryActions(entry) : undefined;
        return (
          <View
            key={post.id}
            style={{
              width: "33.333%",
              aspectRatio: 1,
              padding: isShortGrid ? spacing[1] : 1,
            }}
          >
            <View
              style={{
                flex: 1,
                borderRadius: isShortGrid ? componentRadii.card : 0,
                overflow: "hidden",
              }}
            >
              <PostTile
                post={post}
                label={
                  isEditing
                    ? `Choose for ${dishName}`
                    : `Open ${dishName} at ${post.venueName || "this stall"}${medal ? `, ${medal}` : ""}${onlyMe ? ", Only me" : ""}`
                }
                onlyMe={onlyMe}
                place={place}
                badgeSize={34}
                onPress={isEditing && ownActions ? ownActions : () => openPost(post)}
                onLongPress={ownActions}
                testID={`food-portfolio-tile-${post.id}`}
              />
            </View>
          </View>
        );
      })}
    </View>
  );

  const diaryBody =
    portfolio.entriesState === "loading" && entries.length === 0 ? (
      <View testID="food-portfolio-loading">
        <ProfileGridSkeleton />
      </View>
    ) : portfolio.entriesState === "failed" && entries.length === 0 ? (
      <EmptyState
        title="Couldn't load dishes"
        body="Check your connection and try again."
        icon={<AppSymbol name="noPosts" size={36} weight="regular" color={palette.textSecondary} />}
        ctaLabel="Retry"
        onPress={portfolio.retry}
      />
    ) : entries.length === 0 ? (
      <EmptyState
        title={isSelf ? "Post your first dish" : "No dishes yet"}
        body={
          isSelf
            ? "Snap what you eat. Every dish you post goes in your diary."
            : `${ownerName} hasn't posted a dish yet.`
        }
        icon={<PortfolioEmptyIllustration testID="food-portfolio-empty-art" />}
        ctaLabel={isSelf ? "Add a dish" : undefined}
        onPress={isSelf ? openComposer : undefined}
      />
    ) : (
      <>
        {grid}
        {isSelf && !isEditing ? (
          <Button
            testID="food-portfolio-post"
            label="Add a dish"
            leftIcon={<AppSymbol name="camera" size={18} color={palette.textOnPrimary} />}
            onPress={openComposer}
          />
        ) : null}
        {portfolio.hasMoreEntries ? (
          <Button
            label="Load more"
            variant="ghost"
            size="sm"
            loading={portfolio.isLoadingMore}
            onPress={portfolio.loadMore}
          />
        ) : null}
      </>
    );

  const stallsBody =
    portfolio.stallsState === "loading" ? (
      <View style={{ gap: spacing[2] }}>
        <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
      </View>
    ) : portfolio.stallsState === "failed" ? (
      <EmptyState
        title="Couldn't load stalls"
        body="Check your connection and try again."
        icon={<AppSymbol name="stall" size={36} weight="regular" color={palette.textSecondary} />}
        ctaLabel="Retry"
        onPress={portfolio.retry}
      />
    ) : portfolio.stalls.length === 0 ? (
      <EmptyState
        title="No stalls yet"
        body={
          isSelf
            ? "Stalls show here once you post a dish from them."
            : `Stalls show here once ${ownerName} posts a dish.`
        }
        icon={<AppSymbol name="stall" size={36} weight="regular" color={palette.textSecondary} />}
      />
    ) : (
      <View
        style={{ borderRadius: componentRadii.card, backgroundColor: palette.surface }}
        testID="food-portfolio-stalls"
      >
        {portfolio.stalls.map((stall, index) => (
          <Pressable
            key={stall.venueId}
            accessibilityRole="button"
            accessibilityLabel={`${stall.venueName}, ${stall.dishCount} ${dishWord(stall.dishCount)} posted`}
            onPress={() => navigation.navigate("StallDetail", { venueId: stall.venueId })}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: spacing[3],
              minHeight: 56,
              paddingHorizontal: spacing[4],
              paddingVertical: spacing[2],
              backgroundColor: pressed ? palette.bgSoft : "transparent",
              borderTopWidth: index === 0 ? 0 : 1,
              borderTopColor: palette.border,
            })}
          >
            <AppSymbol name="stall" size={20} color={palette.textSecondary} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyBold" numberOfLines={1}>
                {stall.venueName}
              </AppText>
              {stall.buildingName ? (
                <AppText variant="micro" tone="secondary" numberOfLines={1}>
                  {stall.buildingName}
                </AppText>
              ) : null}
            </View>
            <AppText variant="bodySmall" tone="secondary">
              {stall.dishCount} {dishWord(stall.dishCount)}
            </AppText>
            <AppSymbol name="chevronRight" size={14} color={palette.textMuted} />
          </Pressable>
        ))}
      </View>
    );

  return (
    <View style={{ gap: spacing[3] }} testID="food-portfolio-section">
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <AppText variant="h2" accessibilityRole="header" style={{ flex: 1 }}>
          Food Portfolio
        </AppText>
        {rankLabel ? (
          <Pressable
            testID="food-portfolio-rank"
            accessibilityRole="button"
            accessibilityLabel={`Rank ${rankLabel}`}
            accessibilityHint="Opens the Leaderboard"
            hitSlop={4}
            onPress={openLeaderboard}
            style={{ justifyContent: "center", minHeight: 44, paddingHorizontal: spacing[1] }}
          >
            <AppText variant="bodySmall" tone="accent" style={{ fontWeight: "700" }}>
              {rankLabel}
            </AppText>
          </Pressable>
        ) : null}
        {isSelf && hasPublicEntries ? (
          <Pressable
            testID="food-portfolio-share"
            accessibilityRole="button"
            accessibilityLabel="Share your Food Portfolio"
            accessibilityHint="Makes a picture of your dishes to share"
            hitSlop={4}
            onPress={() => setIsSharing(true)}
            style={{ alignItems: "center", height: 44, justifyContent: "center", width: 44 }}
          >
            <AppSymbol name="share" size={20} color={palette.accentText} />
          </Pressable>
        ) : null}
      </View>

      {foods.slice(0, FOODS_ON_PROFILE).map((food) => (
        <FoodCard
          key={food.foodType}
          food={food}
          ownerId={userId}
          ownerName={ownerName}
          onPress={() => openFoods(food.foodType)}
        />
      ))}
      {foods.length > 0 || (isSelf && hasPublicEntries) ? (
        <Button
          testID="food-portfolio-open-ranking"
          label={
            foods.length === 0
              ? "Rank your dishes"
              : foods.length > FOODS_ON_PROFILE
                ? `See all ${foods.length} foods`
                : isSelf
                  ? "Open my Food Portfolio"
                  : "Open Food Portfolio"
          }
          variant="secondary"
          onPress={() => openFoods()}
        />
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing[2] }}>
        <View style={{ flex: 1 }}>
          <SegmentedControl
            testID="food-portfolio-tabs"
            accessibilityLabel="Show the diary or stalls"
            options={[
              {
                value: "diary",
                label: diaryCount ? `Diary ${diaryCount}` : "Diary",
                accessibilityLabel: diaryCount ? `Show diary, ${diaryCount}` : "Show diary",
              },
              {
                value: "stalls",
                label: stallCount ? `Stalls ${stallCount}` : "Stalls",
                accessibilityLabel: stallCount ? `Show stalls, ${stallCount}` : "Show stalls",
              },
            ]}
            value={tab}
            onChange={(value) => {
              setTab(value);
              if (value !== "diary") setIsEditing(false);
            }}
          />
        </View>
        {isSelf && tab === "diary" && entries.length > 0 ? (
          <Pressable
            testID="food-portfolio-edit"
            accessibilityRole="button"
            accessibilityLabel={isEditing ? "Done choosing" : "Edit your dishes"}
            accessibilityHint={
              isEditing ? undefined : "Then tap a dish to rank it or make it Only me"
            }
            hitSlop={8}
            onPress={() => setIsEditing((value) => !value)}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: spacing[1] }}
          >
            <AppText variant="bodySmall" style={{ color: palette.accentText }}>
              {isEditing ? "Done" : "Edit"}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {isEditing ? (
        <View
          testID="food-portfolio-edit-bar"
          style={{
            padding: spacing[3],
            borderRadius: componentRadii.card,
            backgroundColor: palette.orangeLight,
          }}
        >
          <AppText variant="bodySmall">
            Tap a dish to rank it with your others, or to make it Only me.
          </AppText>
        </View>
      ) : null}

      {tab === "diary" ? diaryBody : stallsBody}
      {isSelf && isSharing ? (
        <FoodPortfolioShareSheet
          visible
          onClose={() => setIsSharing(false)}
          card={{
            kind: "portfolio",
            ownerId: userId,
            ownerName,
            // Only me entries never go on a picture meant for others.
            photos: portfolioCardPhotos(medalPosts, publicPosts),
            statLine: portfolioCardStatLine(
              publicPosts.length,
              portfolio.stallsState === "loaded" ? portfolio.stalls.length : null,
            ),
          }}
        />
      ) : null}
    </View>
  );
}
