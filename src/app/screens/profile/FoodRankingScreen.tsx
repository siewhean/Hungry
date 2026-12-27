import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, Share, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { PostTile } from "@/components/foodPortfolio/FoodPortfolioSection";
import { FoodPortfolioShareSheet } from "@/components/foodPortfolio/FoodPortfolioShareSheet";
import { RankingLikeButton } from "@/components/foodPortfolio/RankingLikeButton";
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
import { FOOD_PORTFOLIO_MAX_PINS } from "@/features/foodPortfolio/foodPortfolioLoaders";
import {
  bestLabel,
  dishChoices,
  placeCandidates,
  rankingSummary,
  rankingTitle,
  unrankedFoods,
  type UnrankedFood,
} from "@/features/foodPortfolio/foodRanking";
import {
  dishTypeWords,
  entryName,
  topThreePlaceOptions,
  type PortfolioEntryAction,
} from "@/features/foodPortfolio/portfolioEntryActions";
import { portfolioCardPhotos, portfolioCardStatLine } from "@/features/foodPortfolio/shareCards";
import { useFoodPortfolio } from "@/features/foodPortfolio/useFoodPortfolio";
import { profileShareUrl } from "@/features/share/profileShare";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { biteToStallPost } from "@/lib/services/postTransforms";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, PortfolioDiaryEntry } from "@/lib/services/types";
import { askChoice } from "@/store/useChoiceSheetStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "FoodRanking">;

const PLACES = Array.from({ length: FOOD_PORTFOLIO_MAX_PINS }, (_, index) => index + 1);
/** Follows whose rankings are offered under someone's ranking. */
const FOLLOWING_LIMIT = 10;

type Person = { userId: string; displayName: string; avatarUrl?: string };

/**
 * The owner's name and photo, for a page opened from a link or a list that only knows the id.
 * "missing": no such account, or it is hidden from this viewer.
 */
function useRankingOwner(userId: string, isSelf: boolean) {
  const [owner, setOwner] = useState<{ name?: string; avatarUrl?: string; missing: boolean }>({
    missing: false,
  });
  useEffect(() => {
    if (isSelf) return;
    let isActive = true;
    setOwner({ missing: false });
    void getHungryService()
      .profile.getPublicProfile(userId)
      .then((row) => {
        if (!isActive) return;
        setOwner(
          row
            ? { name: row.displayName?.trim(), avatarUrl: row.avatarUrl, missing: false }
            : { missing: true },
        );
      })
      .catch((error) => {
        reportError(error, { screen: "FoodRanking", action: "load_owner" });
      });
    return () => {
      isActive = false;
    };
  }, [isSelf, userId]);
  return owner;
}

/** People you follow, so their rankings are one tap away. Hidden while empty or failed. */
function useFollowedPeople(viewerId: string | undefined, enabled: boolean): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!enabled || !viewerId) {
      setPeople([]);
      return;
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

function SectionTitle({ children }: { children: string }) {
  return (
    <AppText variant="h3" accessibilityRole="header">
      {children}
    </AppText>
  );
}

/**
 * One person's food ranking: their top three dishes, then their best of each food (best laksa,
 * best chicken rice). Anyone can open it, like a dish, follow the person and share it. On your own
 * you also choose and move the dishes, see which foods still need a best, and post a new dish.
 */
export function FoodRankingScreen(props: Props) {
  // A link can swap the person on an open page: start again, so one person's dishes never show
  // under another's name.
  return <PersonFoodRanking key={props.route.params.userId} {...props} />;
}

function PersonFoodRanking({ navigation, route }: Props) {
  const { userId, userName } = route.params;
  const { componentRadii, palette, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const viewerName = useProfileStore((state) => state.profile.displayName);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const initializeInteractions = useSocialStore((state) => state.initializeInteractions);
  const showToast = useUIStore((state) => state.showToast);
  const isSelf = isAuthenticated && userId === viewerId;
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const portfolio = useFoodPortfolio(userId, FEATURE_FLAGS.foodPortfolioEnabled, reloadKey);
  const { entries, picks, picksReadStartedAt, picksState } = portfolio;
  const owner = useRankingOwner(userId, isSelf);
  const ownerName = isSelf ? viewerName : userName?.trim() || owner.name;
  const following = useFollowedPeople(viewerId, isAuthenticated && peopleLinksEnabled());

  const rankedPosts = useMemo(
    () => [...picks.topThree.map((pick) => pick.post), ...picks.bests.map((best) => best.post)],
    [picks],
  );
  useEffect(() => {
    if (rankedPosts.length > 0) {
      initializeInteractions(
        rankedPosts.map((post) => biteToStallPost(post)),
        picksReadStartedAt,
      );
    }
  }, [initializeInteractions, picksReadStartedAt, rankedPosts]);
  useEffect(() => {
    if (picksState !== "loading") setRefreshing(false);
  }, [picksState, picks]);

  const publicEntries = entries.filter((entry) => entry.visibility !== "private");
  const toRank = isSelf ? unrankedFoods(entries, picks) : [];
  const hasRanking = rankedPosts.length > 0;
  const returnTo = { userId, userName: ownerName };

  const openPost = (post: Bite) => {
    trackAnalyticsEvent("profile_item_opened", { kind: "post", source: "food_ranking" });
    navigation.navigate("ActivityPostDetail", { postId: post.id });
  };
  const openComposer = () => {
    trackAnalyticsEvent("food_portfolio_post_tapped", { source: "food_ranking" });
    navigation.navigate("Post");
  };
  const openRanking = (person: Person) => {
    trackAnalyticsEvent("food_ranking_opened", { source: "ranking" });
    navigation.push("FoodRanking", { userId: person.userId, userName: person.displayName });
  };

  const change = async (
    entry: PortfolioDiaryEntry,
    action: PortfolioEntryAction,
    message: string,
    place?: number,
  ) => {
    const done = await portfolio.changeEntry(entry, action, place);
    if (done) trackAnalyticsEvent("food_ranking_changed", { action });
    showToast(
      done
        ? { message, tone: "success" }
        : { message: "Couldn't save that. Try again.", tone: "error" },
    );
  };

  /** A ranked dish as a diary entry, also when it is older than the entries read so far. */
  const entryFor = (post: Bite, foodType?: string): PortfolioDiaryEntry =>
    entries.find((entry) => entry.post.id === post.id) ?? {
      post,
      visibility: "public",
      dishFoodType: foodType,
      pickKinds: [],
    };

  const choosePlace = async (place: number) => {
    const candidates = placeCandidates(entries, picks, place);
    if (candidates.length === 0) {
      showToast({
        message:
          portfolio.entriesState === "loading"
            ? "Your dishes are still loading. Try again in a moment."
            : portfolio.entriesState === "failed"
              ? "Couldn't load your dishes. Try again."
              : portfolio.hasMoreEntries
                ? "Show older dishes to fill this place."
                : "Post another dish to fill this place.",
        tone: "info",
      });
      return;
    }
    const chosen = await askChoice({
      title: `Which dish is your #${place}?`,
      options: dishChoices(candidates, picks),
    });
    const entry = candidates.find((candidate) => candidate.post.id === chosen);
    if (entry) await change(entry, "top_three", `Now #${place} in your top three.`, place);
  };

  const chooseBest = async (food: UnrankedFood) => {
    const words = dishTypeWords(food.foodType);
    let entry: PortfolioDiaryEntry | undefined = food.entries[0];
    if (food.entries.length > 1) {
      const chosen = await askChoice({
        title: `Which is your best ${words}?`,
        options: dishChoices(food.entries),
      });
      entry = food.entries.find((candidate) => candidate.post.id === chosen);
    }
    if (entry) await change(entry, "best", `Now your best ${words}.`);
  };

  const editTop = async (post: Bite, place: number) => {
    const choice = await askChoice({
      title: `#${place}: ${entryName(post)}`,
      options: [
        { id: "move", label: "Move to another place" },
        { id: "change", label: `Choose another dish for #${place}` },
        { id: "remove", label: "Take out of my top three" },
      ],
    });
    const entry = entryFor(post);
    if (choice === "change") await choosePlace(place);
    if (choice === "remove") {
      await change(entry, "remove_top_three", "Taken out of your top three.");
    }
    if (choice === "move") {
      const next = await askChoice({
        title: "Which place?",
        options: topThreePlaceOptions(entry, picks).filter((option) => option.id !== String(place)),
      });
      if (next) {
        await change(entry, "top_three", `Now #${next} in your top three.`, Number(next));
      }
    }
  };

  const editBest = async (post: Bite, foodType: string) => {
    const words = dishTypeWords(foodType);
    const others = publicEntries.filter(
      (entry) =>
        entry.post.id !== post.id &&
        entry.dishFoodType?.trim().toLowerCase() === foodType.trim().toLowerCase(),
    );
    const choice = await askChoice({
      title: `${bestLabel(foodType)}: ${entryName(post)}`,
      options: [
        ...(others.length > 0 ? [{ id: "change", label: `Choose another ${words}` }] : []),
        { id: "remove", label: `Stop being my best ${words}` },
      ],
    });
    if (choice === "change") await chooseBest({ foodType, entries: others });
    if (choice === "remove") {
      await change(entryFor(post, foodType), "remove_best", `No longer your best ${words}.`);
    }
  };

  const share = useCallback(async () => {
    if (isSelf) {
      setIsSharing(true);
      return;
    }
    try {
      const url = profileShareUrl(userId, "system_share");
      await Share.share({ message: `${rankingTitle(ownerName, false)} on Hungry: ${url}` });
      trackAnalyticsEvent("food_ranking_link_shared", { self: false });
    } catch (error) {
      reportError(error, { screen: "FoodRanking", action: "share_link" });
      showToast({ message: "Couldn't open sharing. Try again.", tone: "error" });
    }
  }, [isSelf, ownerName, showToast, userId]);

  const dishText = (post: Bite, size: "large" | "small") => (
    <View style={{ flex: 1, minWidth: 0 }}>
      <AppText
        variant={size === "large" ? "h3" : "bodyBold"}
        numberOfLines={size === "large" ? 2 : 1}
      >
        {post.dishName || "Dish"}
      </AppText>
      {post.venueName ? (
        <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
          {post.venueName}
        </AppText>
      ) : null}
    </View>
  );

  /** A best: the dish and its stall, or the stall alone when the dish name only repeats the food. */
  const bestText = (post: Bite, foodType: string) => {
    const repeats = post.dishName?.trim().toLowerCase() === foodType.trim().toLowerCase();
    if (!repeats || !post.venueName) return dishText(post, "small");
    return (
      <>
        <AppText variant="bodyBold" numberOfLines={1}>
          {post.venueName}
        </AppText>
        {post.buildingName ? (
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
            {post.buildingName}
          </AppText>
        ) : null}
      </>
    );
  };

  const editButton = (label: string, onPress: () => void, testID: string) => (
    <IconButton
      variant="ghost"
      size={44}
      icon={<AppSymbol name="rowActions" size={18} color={palette.textSecondary} />}
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
    />
  );

  const topPlace = (place: number, large: boolean): ReactNode => {
    const post = picks.topThree.find((pick) => pick.place === place)?.post;
    if (!post) {
      if (!isSelf) return null;
      return (
        <Pressable
          key={place}
          accessibilityRole="button"
          accessibilityLabel={`Choose your number ${place} dish`}
          onPress={() => void choosePlace(place)}
          testID={`ranking-empty-${place}`}
          style={({ pressed }) => ({
            alignItems: "center",
            backgroundColor: pressed ? palette.bgSoft : "transparent",
            borderColor: palette.border,
            borderRadius: componentRadii.card,
            borderStyle: "dashed",
            borderWidth: 1.5,
            flex: large ? undefined : 1,
            gap: spacing[1],
            justifyContent: "center",
            minHeight: large ? 96 : 140,
            padding: spacing[3],
          })}
        >
          <AppSymbol name="add" size={20} color={palette.accentText} />
          <AppText variant="bodySmallBold">{`Choose #${place}`}</AppText>
        </Pressable>
      );
    }
    return (
      <View
        key={place}
        testID={`ranking-top-${place}`}
        style={{
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: componentRadii.card,
          borderWidth: 1,
          flex: large ? undefined : 1,
          overflow: "hidden",
        }}
      >
        <View style={{ aspectRatio: large ? 16 / 10 : 4 / 3 }}>
          <PostTile
            post={post}
            label={`Number ${place}: open ${post.dishName || "dish"} at ${post.venueName || "this stall"}`}
            selectedIndex={place - 1}
            badgeSize={large ? 36 : 28}
            showCaption={false}
            onPress={() => openPost(post)}
            testID={`ranking-open-${place}`}
          />
        </View>
        <View
          style={{
            alignItems: large ? "center" : "stretch",
            flexDirection: large ? "row" : "column",
            paddingBottom: large ? spacing[2] : 0,
            paddingLeft: spacing[3],
            paddingRight: large ? spacing[1] : spacing[3],
            paddingTop: spacing[2],
          }}
        >
          {dishText(post, large ? "large" : "small")}
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              justifyContent: "space-between",
              marginHorizontal: large ? 0 : -spacing[2],
              minHeight: 44,
            }}
          >
            <RankingLikeButton post={post} returnTo={returnTo} />
            {isSelf ? (
              <View style={{ marginLeft: "auto" }}>
                {editButton(
                  `Change number ${place}, ${post.dishName || "dish"}`,
                  () => void editTop(post, place),
                  `ranking-edit-${place}`,
                )}
              </View>
            ) : null}
          </View>
        </View>
      </View>
    );
  };

  // With nothing ranked, your own page is built from your posted dishes, so it waits for them (and
  // says when they cannot be read) instead of looking as if you had posted none.
  const needsEntries = isSelf && entries.length === 0;
  const bodyState = hasRanking
    ? "loaded"
    : picksState === "loaded" && needsEntries
      ? portfolio.entriesState
      : picksState;

  // With a ranking on screen, the dishes it is chosen from load (or fail) under it.
  const entriesPending =
    isSelf && hasRanking && entries.length === 0 ? portfolio.entriesState : null;

  const showTop = picks.topThree.length > 0 || (isSelf && publicEntries.length > 0);
  // Someone else's ranking can hold only #2 and #3: the first one they have takes the big card.
  const shownPlaces = isSelf
    ? PLACES
    : PLACES.filter((place) => picks.topThree.some((pick) => pick.place === place));
  const [firstPlace, ...otherPlaces] = shownPlaces;

  const body =
    bodyState === "loading" ? (
      <View style={{ gap: spacing[3] }} testID="food-ranking-loading">
        <Skeleton width="100%" height={220} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
      </View>
    ) : bodyState === "failed" ? (
      <EmptyState
        kind="error"
        title="Couldn't load this ranking"
        body="Check your connection and try again."
        ctaLabel="Try again"
        onPress={portfolio.retry}
      />
    ) : !hasRanking && !isSelf ? (
      <EmptyState
        title={owner.missing ? "This ranking isn't available" : "Nothing ranked yet"}
        body={
          owner.missing
            ? "The account may be private or may have been removed."
            : `${ownerName ?? "This diner"} hasn't ranked any dishes yet.`
        }
        icon={<PortfolioEmptyIllustration testID="food-ranking-empty-art" />}
      />
    ) : needsEntries && !hasRanking ? (
      <EmptyState
        title="Start your food ranking"
        body="Post a dish you love, then rank it. Your friends can see your best laksa, chicken rice and more."
        icon={<PortfolioEmptyIllustration testID="food-ranking-empty-art" />}
        ctaLabel="Post a dish"
        onPress={openComposer}
      />
    ) : (
      <>
        {showTop && firstPlace ? (
          <View style={{ gap: spacing[2] }} testID="food-ranking-top">
            <SectionTitle>Top 3</SectionTitle>
            {topPlace(firstPlace, true)}
            {otherPlaces.length > 0 ? (
              <View style={{ flexDirection: "row", gap: spacing[2] }}>
                {otherPlaces.map((place) => topPlace(place, false))}
              </View>
            ) : null}
          </View>
        ) : null}

        {picks.bests.length > 0 ? (
          <View style={{ gap: spacing[1] }} testID="food-ranking-bests">
            <SectionTitle>Best of each food</SectionTitle>
            {picks.bests.map(({ foodType, post }, index) => (
              <View
                key={foodType}
                testID={`ranking-best-${post.id}`}
                style={{
                  alignItems: "center",
                  borderTopColor: palette.border,
                  borderTopWidth: index === 0 ? 0 : 1,
                  flexDirection: "row",
                  gap: spacing[2],
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${bestLabel(foodType)}: open ${entryName(post)}`}
                  onPress={() => openPost(post)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    backgroundColor: pressed ? palette.bgSoft : "transparent",
                    flex: 1,
                    flexDirection: "row",
                    gap: spacing[3],
                    minHeight: 80,
                    minWidth: 0,
                    paddingVertical: spacing[2],
                  })}
                >
                  <View
                    style={{
                      borderRadius: componentRadii.card,
                      height: 64,
                      overflow: "hidden",
                      width: 64,
                    }}
                  >
                    <PostTile post={post} label="" showCaption={false} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="micro" tone="accent" style={{ fontWeight: "700" }}>
                      {bestLabel(foodType)}
                    </AppText>
                    {bestText(post, foodType)}
                  </View>
                </Pressable>
                <RankingLikeButton post={post} returnTo={returnTo} />
                {isSelf
                  ? editButton(
                      `Change your best ${dishTypeWords(foodType)}`,
                      () => void editBest(post, foodType),
                      `ranking-edit-best-${post.id}`,
                    )
                  : null}
              </View>
            ))}
          </View>
        ) : null}

        {toRank.length > 0 ? (
          <View style={{ gap: spacing[1] }} testID="food-ranking-to-rank">
            <SectionTitle>Still to rank</SectionTitle>
            {toRank.map((food, index) => {
              const words = dishTypeWords(food.foodType);
              const count = food.entries.length;
              return (
                <ListRow
                  key={food.foodType}
                  first={index === 0}
                  title={food.foodType}
                  subtitle={
                    count > 1
                      ? `${count} dishes posted`
                      : food.entries[0].post.dishName?.trim().toLowerCase() === words
                        ? food.entries[0].post.venueName || "1 dish posted"
                        : entryName(food.entries[0].post)
                  }
                  trailing={
                    <Button
                      label={count === 1 ? "Make it my best" : "Pick the best"}
                      accessibilityLabel={
                        count === 1
                          ? `Make ${entryName(food.entries[0].post)} your best ${words}`
                          : `Pick your best ${words}`
                      }
                      variant="secondary"
                      size="sm"
                      fullWidth={false}
                      onPress={() => void chooseBest(food)}
                      testID={`ranking-rank-${words.replace(/\s+/g, "-")}`}
                    />
                  }
                />
              );
            })}
          </View>
        ) : null}

        {entriesPending === "loading" ? (
          <View
            accessible
            accessibilityLabel="Loading your dishes"
            testID="food-ranking-dishes-loading"
          >
            <Skeleton width="100%" height={56} borderRadius={componentRadii.card} />
          </View>
        ) : entriesPending === "failed" ? (
          <View style={{ gap: spacing[2] }} testID="food-ranking-dishes-failed">
            <AppText tone="secondary">Couldn&apos;t load your other dishes.</AppText>
            <Button label="Try again" variant="secondary" size="sm" onPress={portfolio.retry} />
          </View>
        ) : null}

        {isSelf && portfolio.hasMoreEntries ? (
          <Button
            testID="food-ranking-older"
            label="Show older dishes"
            accessibilityHint="Adds more of your dishes to rank"
            variant="ghost"
            size="sm"
            loading={portfolio.isLoadingMore}
            onPress={portfolio.loadMore}
          />
        ) : null}

        {isSelf ? (
          <Button
            testID="food-ranking-post"
            label="Post a dish"
            leftIcon={<AppSymbol name="camera" size={18} color={palette.textOnPrimary} />}
            onPress={openComposer}
          />
        ) : null}
      </>
    );

  const followedOthers = following.filter((person) => person.userId !== userId);
  const summary = rankingSummary(picks);

  return (
    <ProfileScreenShell
      title={rankingTitle(ownerName, isSelf)}
      testID="food-ranking-screen"
      headerRight={
        hasRanking ? (
          <IconButton
            variant="ghost"
            size={44}
            icon={<AppSymbol name="share" size={20} color={palette.text} />}
            accessibilityLabel={isSelf ? "Share your food ranking" : "Share this food ranking"}
            onPress={() => void share()}
            testID="food-ranking-share"
          />
        ) : undefined
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            setReloadKey((key) => key + 1);
          }}
        />
      }
    >
      {isSelf ? (
        <AppText variant="bodySmall" tone="secondary">
          {summary ?? "Rank the dishes you have posted. Everyone can see your ranking."}
        </AppText>
      ) : ownerName ? (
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
          <SectionTitle>From people you follow</SectionTitle>
          {followedOthers.map((person, index) => (
            <ListRow
              key={person.userId}
              first={index === 0}
              title={person.displayName}
              chevron
              leading={<Avatar name={person.displayName} uri={person.avatarUrl} size={44} />}
              accessibilityLabel={`${person.displayName}'s food ranking`}
              onPress={() => openRanking(person)}
              testID={`ranking-person-${person.userId}`}
            />
          ))}
        </View>
      ) : null}
      {peopleLinksEnabled() ? (
        <PeopleSuggestionsSection
          title="More food rankings"
          max={5}
          excludeUserIds={new Set([userId, ...following.map((person) => person.userId)])}
          rowHint="Opens their food ranking"
          onOpen={openRanking}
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
            // Ranked dishes only: they are always public.
            photos: portfolioCardPhotos(rankedPosts, []),
            statLine:
              summary ?? portfolioCardStatLine(publicEntries.length, portfolio.stalls.length),
          }}
        />
      ) : null}
    </ProfileScreenShell>
  );
}
