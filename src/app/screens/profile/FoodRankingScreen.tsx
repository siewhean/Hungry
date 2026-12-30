import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, Share, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { FoodPortfolioShareSheet } from "@/components/foodPortfolio/FoodPortfolioShareSheet";
import { FoodCard } from "@/components/foodRanking/FoodCard";
import { PostTile } from "@/components/foodRanking/PostTile";
import { RankingTitle } from "@/components/foodRanking/RankingTitle";
import { PortfolioEmptyIllustration } from "@/components/icons/food/SocialIllustrations";
import { PeopleSuggestionsSection } from "@/components/social/PeopleSuggestionsSection";
import { PersonFollowPill, peopleLinksEnabled } from "@/components/social/PersonFollowPill";
import {
  AppSymbol,
  AppText,
  Avatar,
  Button,
  EmptyState,
  IconButton,
  ListRow,
  Skeleton,
} from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { portfolioCardPhotos, portfolioCardStatLine } from "@/features/foodPortfolio/shareCards";
import { useFoodPortfolio } from "@/features/foodPortfolio/useFoodPortfolio";
import {
  foodWords,
  rankingSummary,
  rankingTitle,
  unrankedFoods,
} from "@/features/foodRanking/foodRanking";
import { useFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { useRankingOwner } from "@/features/foodRanking/useRankingOwner";
import { foodRankingShareUrl } from "@/features/share/profileShare";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { biteToStallPost } from "@/lib/services/postTransforms";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { FoodRankingFoodPage } from "./FoodRankingFoodPage";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "FoodRanking">;

/** Follows whose Food Portfolios are offered under someone's. */
const FOLLOWING_LIMIT = 10;

type Person = { userId: string; displayName: string; avatarUrl?: string };

/** People you follow, so their Food Portfolios are one tap away. Hidden while empty or failed. */
function useFollowedPeople(viewerId: string | undefined, enabled: boolean): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!enabled || !viewerId) {
      setPeople([]);
      return undefined;
    }
    let isActive = true;
    void getHungryService()
      .social.listFollowing(viewerId, { limit: FOLLOWING_LIMIT })
      .then((rows) => {
        if (isActive) setPeople(rows);
      })
      .catch((error) => {
        reportError(error, { screen: "FoodRanking", action: "load_following" });
      });
    return () => {
      isActive = false;
    };
  }, [enabled, viewerId]);
  return people;
}

/** Someone's Food Portfolio (every food they ranked), or with `foodType` their ranking of one. */
export function FoodRankingScreen(props: Props) {
  const { foodType, userId } = props.route.params;
  // A link can swap the person or the food on an open page: start again, so one person's dishes
  // never show under another's name.
  return foodType?.trim() ? (
    <FoodRankingFoodPage key={`${userId}:${foodType}`} {...props} foodType={foodType.trim()} />
  ) : (
    <PersonFoodPortfolio key={userId} {...props} />
  );
}

/**
 * One card for each food this person ranked. Anyone can open it, like a food, follow the person
 * and share it. Your own also lists the foods you posted and have not ranked yet.
 */
function PersonFoodPortfolio({ navigation, route }: Props) {
  const { userId, userName } = route.params;
  const { componentRadii, palette, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const viewerName = useProfileStore((state) => state.profile.displayName);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const initializeInteractions = useSocialStore((state) => state.initializeInteractions);
  const showToast = useUIStore((state) => state.showToast);
  const isSelf = isAuthenticated && userId === viewerId;
  const [refreshing, setRefreshing] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const rankings = useFoodRankings(userId, FEATURE_FLAGS.foodPortfolioEnabled);
  // Your posted dishes say what is still to rank; nobody else's page needs them.
  const portfolio = useFoodPortfolio(
    isSelf ? userId : undefined,
    FEATURE_FLAGS.foodPortfolioEnabled,
  );
  const owner = useRankingOwner(userId, isSelf);
  const ownerName = isSelf ? viewerName : userName?.trim() || owner.name;
  const following = useFollowedPeople(viewerId, isAuthenticated && peopleLinksEnabled());

  const foods = useMemo(() => rankings.data?.foods ?? [], [rankings.data]);
  const rankedPosts = useMemo(() => foods.flatMap((food) => food.top.map((d) => d.post)), [foods]);
  const { readStartedAt, refresh, state } = rankings;
  useEffect(() => {
    if (rankedPosts.length > 0) {
      initializeInteractions(
        rankedPosts.map((post) => biteToStallPost(post)),
        readStartedAt,
      );
    }
  }, [initializeInteractions, rankedPosts, readStartedAt]);
  useEffect(() => {
    if (state !== "loading") setRefreshing(false);
  }, [state]);

  const { entries } = portfolio;
  const publicEntries = entries.filter((entry) => entry.visibility === "public");
  const toRank = isSelf && rankings.data ? unrankedFoods(entries, foods) : [];
  const summary = rankingSummary(foods);

  const openFood = (foodType: string) => {
    trackAnalyticsEvent("food_ranking_opened", { source: "food_card" });
    navigation.push("FoodRanking", { userId, userName: ownerName, foodType });
  };
  const openPortfolio = (person: Person) => {
    trackAnalyticsEvent("food_ranking_opened", { source: "ranking" });
    navigation.push("FoodRanking", { userId: person.userId, userName: person.displayName });
  };
  const openComposer = () => {
    trackAnalyticsEvent("food_portfolio_post_tapped", { source: "food_ranking" });
    navigation.navigate("Post");
  };

  const share = useCallback(async () => {
    if (isSelf) {
      setIsSharing(true);
      return;
    }
    try {
      const url = foodRankingShareUrl(userId, undefined, "system_share");
      await Share.share({ message: `${rankingTitle(ownerName, false)} on Hungry: ${url}` });
      trackAnalyticsEvent("food_ranking_link_shared", { self: false });
    } catch (error) {
      reportError(error, { screen: "FoodRanking", action: "share_link" });
      showToast({ message: "Couldn't open sharing. Try again.", tone: "error" });
    }
  }, [isSelf, ownerName, showToast, userId]);

  // With nothing ranked, your own page is built from your posted dishes, so it waits for them (and
  // says when they cannot be read) instead of looking as if you had posted none.
  const waitsForEntries = isSelf && entries.length === 0;
  const bodyState =
    foods.length > 0
      ? "loaded"
      : rankings.data && waitsForEntries
        ? portfolio.entriesState
        : rankings.data
          ? "loaded"
          : state;

  const body =
    bodyState === "loading" ? (
      <View style={{ gap: spacing[3] }} testID="food-ranking-loading">
        <Skeleton width="100%" height={240} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={240} borderRadius={componentRadii.card} />
      </View>
    ) : bodyState === "failed" ? (
      <EmptyState
        kind="error"
        title="Couldn't load this Food Portfolio"
        body="Check your connection and try again."
        ctaLabel="Try again"
        onPress={() => {
          refresh();
          portfolio.retry();
        }}
      />
    ) : foods.length === 0 && !isSelf ? (
      <EmptyState
        title={owner.missing ? "This Food Portfolio isn't available" : "Nothing ranked yet"}
        body={
          owner.missing
            ? "The account may be private or may have been removed."
            : `${ownerName ?? "This diner"} hasn't ranked any food yet.`
        }
        icon={<PortfolioEmptyIllustration testID="food-ranking-empty-art" />}
      />
    ) : foods.length === 0 && publicEntries.length === 0 && !portfolio.hasMoreEntries ? (
      <EmptyState
        title="Start your Food Portfolio"
        body="Post a dish you love, then give it a medal. Your friends can see your best laksa, chicken rice and more."
        icon={<PortfolioEmptyIllustration testID="food-ranking-empty-art" />}
        ctaLabel="Post a dish"
        onPress={openComposer}
      />
    ) : (
      <>
        {foods.map((food) => (
          <FoodCard
            key={food.foodType}
            food={food}
            ownerId={userId}
            ownerName={ownerName}
            onPress={() => openFood(food.foodType)}
          />
        ))}

        {toRank.length > 0 ? (
          <View style={{ gap: spacing[1] }} testID="food-ranking-to-rank">
            <AppText variant="h3" accessibilityRole="header">
              Ready to rank
            </AppText>
            {toRank.map((food, index) => {
              const count = food.entries.length;
              const words = foodWords(food.foodType);
              return (
                <ListRow
                  key={food.foodType}
                  first={index === 0}
                  title={food.foodType}
                  subtitle={count === 1 ? "1 dish posted" : `${count} dishes posted`}
                  leading={
                    <View
                      style={{
                        borderRadius: componentRadii.card,
                        height: 56,
                        overflow: "hidden",
                        width: 56,
                      }}
                    >
                      <PostTile post={food.entries[0].post} label="" showCaption={false} />
                    </View>
                  }
                  trailing={
                    <Button
                      label="Rank"
                      accessibilityLabel={`Rank your ${words}`}
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      onPress={() => navigation.navigate("RankFood", { foodType: food.foodType })}
                      testID={`ranking-rank-${words.replace(/\s+/g, "-")}`}
                    />
                  }
                />
              );
            })}
          </View>
        ) : null}

        {isSelf &&
        foods.length > 0 &&
        entries.length === 0 &&
        portfolio.entriesState === "failed" ? (
          <View style={{ gap: spacing[2] }} testID="food-ranking-dishes-failed">
            <AppText tone="secondary">Couldn&apos;t load your other dishes.</AppText>
            <Button label="Try again" variant="secondary" size="sm" onPress={portfolio.retry} />
          </View>
        ) : null}

        {isSelf && portfolio.hasMoreEntries ? (
          <Button
            testID="food-ranking-older"
            label="Show older dishes"
            accessibilityHint="Adds more of your foods to rank"
            variant="ghost"
            size="sm"
            loading={portfolio.isLoadingMore}
            onPress={portfolio.loadMore}
          />
        ) : null}
      </>
    );

  const followedOthers = following.filter((person) => person.userId !== userId);

  return (
    <ProfileScreenShell
      title={rankingTitle(ownerName, isSelf)}
      titleNode={<RankingTitle ownerName={ownerName} isSelf={isSelf} />}
      testID="food-ranking-screen"
      headerRight={
        foods.length > 0 ? (
          <IconButton
            variant="ghost"
            size={44}
            icon={<AppSymbol name="share" size={20} color={palette.text} />}
            accessibilityLabel={isSelf ? "Share your Food Portfolio" : "Share this Food Portfolio"}
            onPress={() => void share()}
            testID="food-ranking-share"
          />
        ) : (
          // Keeps the title in the middle of the header.
          <View style={{ width: 44 }} />
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            refresh();
            if (isSelf) portfolio.retry();
          }}
        />
      }
    >
      {isSelf && publicEntries.length + foods.length > 0 ? (
        <ListRow
          first
          title={summary ?? "Nothing ranked yet"}
          subtitle="Anyone can see this"
          leading={<Avatar name={ownerName ?? "You"} uri={owner.avatarUrl} size={44} />}
          trailing={
            <Button
              label="Post"
              accessibilityLabel="Post a dish"
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={openComposer}
              testID="food-ranking-post"
            />
          }
        />
      ) : !isSelf && ownerName ? (
        <ListRow
          first
          title={ownerName}
          subtitle={summary ?? undefined}
          leading={<Avatar name={ownerName} uri={owner.avatarUrl} size={44} />}
          accessibilityHint="Opens their profile"
          onPress={() =>
            navigation.navigate("UserProfile", { authorId: userId, authorName: ownerName })
          }
          trailing={
            peopleLinksEnabled() ? (
              <PersonFollowPill
                userId={userId}
                name={ownerName}
                avatarUrl={owner.avatarUrl}
                testID="food-ranking-follow"
              />
            ) : null
          }
          testID="food-ranking-owner"
        />
      ) : null}

      {body}

      {followedOthers.length > 0 ? (
        <View style={{ gap: spacing[1] }} testID="food-ranking-following">
          <AppText variant="h3" accessibilityRole="header">
            From people you follow
          </AppText>
          {followedOthers.map((person, index) => (
            <ListRow
              key={person.userId}
              first={index === 0}
              title={person.displayName}
              chevron
              leading={<Avatar name={person.displayName} uri={person.avatarUrl} size={44} />}
              accessibilityLabel={`${person.displayName}'s Food Portfolio`}
              onPress={() => openPortfolio(person)}
              testID={`ranking-person-${person.userId}`}
            />
          ))}
        </View>
      ) : null}
      {peopleLinksEnabled() ? (
        <PeopleSuggestionsSection
          title="More Food Portfolios"
          max={5}
          excludeUserIds={new Set([userId, ...following.map((person) => person.userId)])}
          rowHint="Opens their Food Portfolio"
          onOpen={openPortfolio}
        />
      ) : null}

      {isSelf && isSharing ? (
        <FoodPortfolioShareSheet
          visible
          onClose={() => setIsSharing(false)}
          card={{
            kind: "portfolio",
            ownerId: userId,
            ownerName: viewerName,
            // Ranked dishes only, as they are now: an older read can hold one that is Only me by now.
            photos: portfolioCardPhotos(state === "loaded" ? rankedPosts : [], []),
            statLine:
              summary ?? portfolioCardStatLine(publicEntries.length, portfolio.stalls.length),
          }}
        />
      ) : null}
    </ProfileScreenShell>
  );
}
