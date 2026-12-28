import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshControl, Share, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { RankedDishCard } from "@/components/foodRanking/RankedDishCard";
import { RankingTitle } from "@/components/foodRanking/RankingTitle";
import { ScoreBars } from "@/components/foodRanking/ScoreBars";
import { PortfolioEmptyIllustration } from "@/components/icons/food/SocialIllustrations";
import {
  AppSymbol,
  AppText,
  Button,
  Chip,
  EmptyState,
  IconButton,
  RailScrollView,
  Skeleton,
  useChipInk,
} from "@/components/ui";
import { distanceFromDiner, formatDistanceLabel } from "@/features/discovery/distanceLabel";
import {
  BUILT_IN_VIEWS,
  MAX_STYLES,
  foodWords,
  locationGroups,
  rankingTitle,
  recommendedGroups,
  styleGroups,
  styleLine,
  styleValueOf,
  type RankingGroup,
} from "@/features/foodRanking/foodRanking";
import {
  refreshFoodRankings,
  useFoodRanking,
  useFoodRankings,
} from "@/features/foodRanking/useFoodRankings";
import { useRankingOwner } from "@/features/foodRanking/useRankingOwner";
import { foodRankingShareUrl } from "@/features/share/profileShare";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { foodRankingErrorMessage } from "@/lib/services/foodRankingUnavailable";
import { biteToStallPost } from "@/lib/services/postTransforms";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { RankedDish } from "@/lib/services/types";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "FoodRanking"> & { foodType: string };

/**
 * One person's ranking of one food ("Sarah's Laksa"), in the view they show first. Anyone can
 * switch the view, like a dish, open it and share the page; the owner also edits what is shown.
 */
export function FoodRankingFoodPage({ navigation, route, foodType }: Props) {
  const { userId, userName } = route.params;
  const { componentRadii, palette, semanticSpacing, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const viewerName = useProfileStore((state) => state.profile.displayName);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const initializeInteractions = useSocialStore((state) => state.initializeInteractions);
  const showToast = useUIStore((state) => state.showToast);
  const permission = useLocationStore((state) => state.permission);
  const currentLocation = useLocationStore((state) => state.currentLocation);
  const manualCoordinate = useLocationStore((state) => state.manualCoordinate);
  const isSelf = isAuthenticated && userId === viewerId;
  const ranking = useFoodRanking(userId, foodType);
  const portfolio = useFoodRankings(userId);
  const owner = useRankingOwner(userId, isSelf);
  const ownerName = isSelf ? viewerName : userName?.trim() || owner.name;
  const [chosenView, setChosenView] = useState<string>();
  const [refreshing, setRefreshing] = useState(false);
  const [isSavingDefault, setIsSavingDefault] = useState(false);
  const chipInk = useChipInk();

  const { readStartedAt, state } = ranking;
  const dishes = useMemo(() => ranking.data?.dishes ?? [], [ranking.data]);
  useEffect(() => {
    if (dishes.length > 0) {
      initializeInteractions(
        dishes.map((dish) => biteToStallPost(dish.post)),
        readStartedAt,
      );
    }
  }, [dishes, initializeInteractions, readStartedAt]);
  useEffect(() => {
    if (state !== "loading") setRefreshing(false);
  }, [state]);

  const food = ranking.data?.foodType ?? foodType;
  const words = foodWords(food);
  const styles = portfolio.data?.styles ?? [];
  const views = [...BUILT_IN_VIEWS, ...styles.map(({ id, name }) => ({ id, label: name }))];
  const defaultView = portfolio.data?.defaultView ?? "ranking";
  const wantedView = chosenView ?? defaultView;
  // A style deleted on another device falls back to the plain ranking.
  const view = views.some((option) => option.id === wantedView) ? wantedView : "ranking";
  const style = styles.find((option) => option.id === view);

  // A style just made opens at once, ready to be filled in.
  const knownStyles = useRef<ReadonlySet<string>>(undefined);
  useEffect(() => {
    if (!portfolio.data) return;
    const added = portfolio.data.styles.find(({ id }) => !knownStyles.current?.has(id));
    if (knownStyles.current && added && isSelf) setChosenView(added.id);
    knownStyles.current = new Set(portfolio.data.styles.map(({ id }) => id));
  }, [isSelf, portfolio.data]);

  const { coordinate, isApproximate } = getEffectiveLocation({
    permission,
    currentLocation,
    manualCoordinate,
  });
  const distanceOf = (dish: RankedDish) =>
    distanceFromDiner(dish, isApproximate ? undefined : coordinate);

  const groups: RankingGroup[] =
    view === "recommended"
      ? recommendedGroups(dishes)
      : view === "location"
        ? locationGroups(dishes, distanceOf)
        : style
          ? styleGroups(dishes, style)
          : [{ id: "ranking", dishes: dishes.map((dish) => ({ dish, rank: dish.place })) }];

  const share = async () => {
    try {
      const url = foodRankingShareUrl(userId, food, "system_share");
      const title = isSelf
        ? `${viewerName ? `${viewerName}'s` : "My"} ${food}`
        : rankingTitle(ownerName, false, food);
      await Share.share({ message: `${title} ranking on Hungry: ${url}` });
      trackAnalyticsEvent("food_ranking_link_shared", { self: isSelf });
    } catch (error) {
      reportError(error, { screen: "FoodRanking", action: "share_food_link" });
      showToast({ message: "Couldn't open sharing. Try again.", tone: "error" });
    }
  };

  const showFirst = async () => {
    setIsSavingDefault(true);
    try {
      await getHungryService().foodRanking.setDefaultView(view);
      setChosenView(view);
      refreshFoodRankings();
      showToast({ message: "Visitors now see this view first.", tone: "success" });
    } catch (error) {
      reportError(error, { screen: "FoodRanking", action: "set_default_view" });
      showToast({
        message: foodRankingErrorMessage(error, "Couldn't save that. Try again."),
        tone: "error",
      });
    } finally {
      setIsSavingDefault(false);
    }
  };

  const editLabel =
    view === "recommended"
      ? "Edit recommendations"
      : style
        ? { order: `Place my ${words}`, score: `Score my ${words}`, groups: `Sort my ${words}` }[
            style.method
          ]
        : "Change my medals";

  const body =
    !ranking.data && state === "loading" ? (
      <View style={{ gap: spacing[3] }} testID="food-page-loading">
        <Skeleton width="100%" height={280} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={104} borderRadius={componentRadii.card} />
        <Skeleton width="100%" height={104} borderRadius={componentRadii.card} />
      </View>
    ) : !ranking.data ? (
      <EmptyState
        kind="error"
        title="Couldn't load this ranking"
        body="Check your connection and try again."
        ctaLabel="Try again"
        onPress={() => {
          ranking.refresh();
          portfolio.refresh();
        }}
      />
    ) : dishes.length === 0 ? (
      <EmptyState
        title={owner.missing ? "This ranking isn't available" : `No ${words} ranked yet`}
        body={
          owner.missing
            ? "The account may be private or may have been removed."
            : isSelf
              ? `Post the ${words} you have tried, then give them medals.`
              : `${ownerName ?? "This diner"} hasn't ranked any ${words}.`
        }
        icon={<PortfolioEmptyIllustration testID="food-page-empty-art" />}
        ctaLabel={isSelf ? `Rank my ${words}` : undefined}
        onPress={isSelf ? () => navigation.navigate("RankFood", { foodType: food }) : undefined}
      />
    ) : (
      groups.map((group, groupIndex) => (
        <View key={group.id} style={{ gap: spacing[3] }} testID={`ranking-group-${group.id}`}>
          {group.title ? (
            <View>
              <AppText variant="h3" accessibilityRole="header">
                {group.title}
              </AppText>
              {group.subtitle ? (
                <AppText variant="bodySmall" tone="secondary">
                  {group.subtitle}
                </AppText>
              ) : null}
            </View>
          ) : null}
          {group.dishes.map(({ dish, rank }, index) => (
            <RankedDishCard
              key={dish.post.id}
              dish={dish}
              foodType={food}
              rank={rank}
              hero={!group.title && groupIndex === 0 && index === 0 && !style}
              distance={formatDistanceLabel(distanceOf(dish), { away: true })}
              returnTo={{ userId, userName: ownerName, foodType: food }}
              onPress={() => {
                trackAnalyticsEvent("profile_item_opened", {
                  kind: "post",
                  source: "food_ranking",
                });
                navigation.navigate("ActivityPostDetail", { postId: dish.post.id });
              }}
            >
              {style?.method === "score" && group.id !== "left" ? (
                <ScoreBars labels={style.labels} scores={styleValueOf(dish, style.id)?.scores} />
              ) : null}
            </RankedDishCard>
          ))}
        </View>
      ))
    );

  const canEdit = isSelf && dishes.length > 0;
  return (
    <ProfileScreenShell
      title={rankingTitle(ownerName, isSelf, food)}
      titleNode={<RankingTitle ownerName={ownerName} isSelf={isSelf} subject={food} />}
      testID="food-page"
      headerRight={
        dishes.length > 0 ? (
          <IconButton
            variant="ghost"
            size={44}
            icon={<AppSymbol name="share" size={20} color={palette.text} />}
            accessibilityLabel={`Share this ${words} ranking`}
            onPress={() => void share()}
            testID="food-page-share"
          />
        ) : (
          <View style={{ width: 44 }} />
        )
      }
      footer={
        canEdit ? (
          <Button
            label={editLabel}
            onPress={() =>
              navigation.navigate("RankFood", {
                foodType: food,
                view: view === "location" ? "ranking" : view,
              })
            }
            testID="food-page-edit"
          />
        ) : undefined
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            ranking.refresh();
            portfolio.refresh();
          }}
        />
      }
    >
      {dishes.length > 0 ? (
        <View>
          <RailScrollView
            horizontal
            accessibilityRole="tablist"
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -semanticSpacing.screenEdge }}
            contentContainerStyle={{
              gap: spacing[2],
              paddingHorizontal: semanticSpacing.screenEdge,
            }}
            testID="food-page-views"
          >
            {views.map((option) => (
              <Chip
                key={option.id}
                label={option.label}
                accessibilityRole="tab"
                selected={option.id === view}
                onPress={() => setChosenView(option.id)}
                testID={`food-view-${option.id}`}
              />
            ))}
            {isSelf && portfolio.data && styles.length < MAX_STYLES ? (
              <Chip
                label="New style"
                accessibilityLabel="Make your own ranking style"
                tone="action"
                leftIcon={<AppSymbol name="add" size={14} color={chipInk(false, "action")} />}
                onPress={() => navigation.navigate("RankingStyle", {})}
                testID="food-view-new"
              />
            ) : null}
          </RailScrollView>
          {portfolio.state === "failed" && !portfolio.data ? (
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
              testID="food-page-views-failed"
            >
              <AppText variant="bodySmall" tone="secondary" style={{ flex: 1 }}>
                {isSelf ? "Couldn't load your styles." : "Couldn't load the other views."}
              </AppText>
              <Button
                label="Try again"
                variant="ghost"
                size="sm"
                fullWidth={false}
                onPress={portfolio.refresh}
              />
            </View>
          ) : null}
          {style || isSelf ? (
            <View
              style={{
                alignItems: "center",
                flexDirection: "row",
                gap: spacing[2],
                justifyContent: "space-between",
              }}
            >
              <AppText variant="bodySmall" tone="secondary" style={{ flex: 1 }}>
                {style ? styleLine(style) : view === defaultView ? "Visitors see this first" : ""}
              </AppText>
              {isSelf && style ? (
                <Button
                  label="Edit style"
                  variant="ghost"
                  size="sm"
                  fullWidth={false}
                  onPress={() => navigation.navigate("RankingStyle", { styleId: style.id })}
                  testID="food-page-edit-style"
                />
              ) : isSelf && view !== defaultView ? (
                <Button
                  label="Show this first"
                  accessibilityHint="Visitors will see this view first on all your foods"
                  variant="ghost"
                  size="sm"
                  fullWidth={false}
                  loading={isSavingDefault}
                  onPress={() => void showFirst()}
                  testID="food-page-show-first"
                />
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {body}
    </ProfileScreenShell>
  );
}
