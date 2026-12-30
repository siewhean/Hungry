import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { DishPickGrid } from "@/components/foodRanking/DishPickGrid";
import { DishValueCard } from "@/components/foodRanking/DishValueCard";
import { OrderList } from "@/components/foodRanking/OrderList";
import { RankPodium } from "@/components/foodRanking/RankPodium";
import { RankingTitle } from "@/components/foodRanking/RankingTitle";
import { ScorePicker } from "@/components/foodRanking/ScorePicker";
import { PortfolioEmptyIllustration } from "@/components/icons/food/SocialIllustrations";
import {
  AppText,
  Button,
  Chip,
  CircularGlassButton,
  EmptyState,
  Input,
  Skeleton,
} from "@/components/ui";
import {
  ADVICE_OPTIONS,
  MAX_RANKED_DISHES,
  MAX_TIP_LENGTH,
  foodWords,
  moveInOrder,
  toggleInOrder,
} from "@/features/foodRanking/foodRanking";
import {
  draftFrom,
  rankingItems,
  styleItems,
  withScore,
  type DishNote,
  type RankingDraft,
} from "@/features/foodRanking/rankingDraft";
import { useDraftGuard } from "@/features/foodRanking/useDraftGuard";
import { loadDishesOfFood } from "@/features/foodRanking/dishesOfFood";
import { refreshFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { foodRankingErrorMessage } from "@/lib/services/foodRankingUnavailable";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, FoodRankingStyle } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "RankFood">;

interface Loaded {
  /** The dishes on offer: ranked ones first in their order, then the rest, newest first. */
  posts: Bite[];
  style?: FoodRankingStyle;
  /** The draft as saved, to tell whether anything changed. */
  saved: RankingDraft;
}

/**
 * Your own ranking of one food. The first three taps give gold, silver and bronze; with a view it
 * edits what that view shows instead: your advice, or your values in one of your styles.
 */
export function RankFoodScreen({ navigation, route }: Props) {
  const { foodType, view = "ranking" } = route.params;
  const { componentRadii, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const showToast = useUIStore((state) => state.showToast);
  const [loaded, setLoaded] = useState<Loaded>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<RankingDraft>({
    order: [],
    notes: {},
    scores: {},
    groups: {},
  });
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);
  const words = foodWords(foodType);
  const ranks = view === "ranking";

  useEffect(() => {
    let isActive = true;
    setFailed(false);
    const { foodRanking } = getHungryService();
    void Promise.all([
      foodRanking.getRanking(viewerId, foodType),
      // Only a new ranking offers dishes that are not in it yet.
      ranks ? loadDishesOfFood(viewerId, foodType) : [],
      ranks || view === "recommended" ? undefined : foodRanking.listFoods(viewerId),
    ])
      .then(([ranking, entries, portfolio]) => {
        if (!isActive) return;
        const style = portfolio?.styles.find((option) => option.id === view);
        if (portfolio && !style) throw new Error("This ranking style is gone.");
        const posts = new Map(ranking.dishes.map(({ post }) => [post.id, post]));
        for (const { post } of entries) if (!posts.has(post.id)) posts.set(post.id, post);
        const saved = draftFrom(ranking.dishes, style);
        setLoaded({ posts: [...posts.values()], style, saved });
        setDraft(saved);
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "RankFood", action: "load" });
        if (isActive) setFailed(true);
      });
    return () => {
      isActive = false;
    };
  }, [attempt, foodType, ranks, view, viewerId]);

  const style = loaded?.style;
  const payload = (value: RankingDraft) =>
    JSON.stringify(style ? styleItems(value, style) : rankingItems(value));
  const isDirty = Boolean(loaded) && payload(draft) !== payload(loaded?.saved ?? draft);
  const close = useDraftGuard(isDirty);

  const postById = useMemo(
    () => new Map((loaded?.posts ?? []).map((post) => [post.id, post])),
    [loaded],
  );
  const chosen = draft.order.flatMap((id) => postById.get(id) ?? []);

  const toggle = (postId: string) => {
    if (!draft.order.includes(postId) && draft.order.length >= MAX_RANKED_DISHES) {
      showToast({ message: `You can rank up to ${MAX_RANKED_DISHES} dishes.`, tone: "error" });
      return;
    }
    setDraft((current) => ({ ...current, order: toggleInOrder(current.order, postId) }));
  };
  const setNote = (postId: string, change: DishNote) =>
    setDraft((current) => ({
      ...current,
      notes: { ...current.notes, [postId]: { ...current.notes[postId], ...change } },
    }));

  const save = async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    setIsSaving(true);
    try {
      const { foodRanking } = getHungryService();
      let message = "Saved.";
      if (style) {
        await foodRanking.saveStyleValues(
          style.id,
          foodType,
          styleItems(draft, style),
          style.labels,
        );
      } else {
        const { announced } = await foodRanking.saveRanking(foodType, rankingItems(draft));
        message =
          draft.order.length === 0
            ? `Your ${words} ranking is removed.`
            : announced
              ? `Your ${words} ranking is up. Your followers will hear about it.`
              : `Your ${words} ranking is saved.`;
      }
      trackAnalyticsEvent("food_ranking_changed", {
        view: style ? style.method : view,
        dishes: draft.order.length,
      });
      successHaptic();
      showToast({ message, tone: "success" });
      refreshFoodRankings();
      // Something changed while this was saving stays on screen, to be saved as well.
      if (payload(draftRef.current) === payload(draft)) close();
      else setLoaded((current) => current && { ...current, saved: draft });
    } catch (error) {
      reportError(error, { screen: "RankFood", action: "save" });
      showToast({
        message: foodRankingErrorMessage(error, "Couldn't save your ranking. Try again."),
        tone: "error",
      });
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  const title = ranks
    ? `Rank your ${words}`
    : view === "recommended"
      ? "Recommended"
      : (style?.name ?? "Your style");

  const orders = ranks || style?.method === "order";
  const body = failed ? (
    <EmptyState
      kind="error"
      title={`Couldn't load your ${words}`}
      body="Check your connection and try again."
      ctaLabel="Try again"
      onPress={() => setAttempt((value) => value + 1)}
    />
  ) : !loaded ? (
    <View style={{ gap: spacing[3] }} testID="rank-food-loading">
      <Skeleton width="100%" height={190} borderRadius={componentRadii.card} />
      <Skeleton width="100%" height={180} borderRadius={componentRadii.card} />
    </View>
  ) : loaded.posts.length === 0 ? (
    <EmptyState
      title={ranks ? `No ${words} posted yet` : `Rank your ${words} first`}
      body={
        ranks
          ? `Post the ${words} you have tried and they show here to rank.`
          : "Give your dishes their medals, then come back to this view."
      }
      icon={<PortfolioEmptyIllustration testID="rank-food-empty-art" />}
      ctaLabel={ranks ? "Post a dish" : `Rank my ${words}`}
      onPress={() =>
        ranks ? navigation.navigate("Post") : navigation.replace("RankFood", { foodType })
      }
    />
  ) : orders ? (
    <>
      <RankPodium posts={chosen} foodType={foodType} />
      <View>
        <AppText variant="h3" accessibilityRole="header">
          {`Your ${words}`}
        </AppText>
        <AppText variant="bodySmall" tone="secondary">
          Tap in order: gold, silver, bronze, then the rest. Tap again to take one out.
        </AppText>
      </View>
      <DishPickGrid
        posts={loaded.posts}
        order={draft.order}
        foodType={foodType}
        onToggle={toggle}
      />
      {chosen.length > 1 ? (
        <View style={{ gap: spacing[1] }}>
          <AppText variant="h3" accessibilityRole="header">
            Change the order
          </AppText>
          <OrderList
            posts={chosen}
            foodType={foodType}
            onMove={(postId, step) =>
              setDraft((current) => ({
                ...current,
                order: moveInOrder(current.order, postId, step),
              }))
            }
          />
        </View>
      ) : null}
    </>
  ) : (
    <>
      <AppText tone="secondary">
        {view === "recommended"
          ? "Tell people which to go for, and what to order there."
          : style?.method === "score"
            ? "Score each dish from 1 to 5. The highest score comes first."
            : "Put each dish in one of your groups."}
      </AppText>
      {loaded.posts.map((post, index) => (
        <DishValueCard key={post.id} post={post} place={index + 1} foodType={foodType}>
          {view === "recommended" ? (
            <>
              <View
                accessibilityRole="radiogroup"
                style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}
              >
                {ADVICE_OPTIONS.map((option) => {
                  const selected = draft.notes[post.id]?.advice === option.id;
                  return (
                    <Chip
                      key={option.id}
                      label={option.label}
                      accessibilityRole="radio"
                      selected={selected}
                      onPress={() => setNote(post.id, { advice: selected ? undefined : option.id })}
                      testID={`advice-${option.id}-${post.id}`}
                    />
                  );
                })}
              </View>
              <Input
                accessibilityLabel="Your tip for this dish"
                placeholder="Your tip, such as what to add"
                maxLength={MAX_TIP_LENGTH}
                value={draft.notes[post.id]?.tip ?? ""}
                onChangeText={(tip) => setNote(post.id, { tip })}
                testID={`tip-${post.id}`}
              />
            </>
          ) : style?.method === "score" ? (
            <ScorePicker
              labels={style.labels}
              scores={draft.scores[post.id]}
              testID={`score-${post.id}`}
              onScore={(label, score) =>
                setDraft((current) => ({
                  ...current,
                  scores: {
                    ...current.scores,
                    [post.id]: withScore(
                      current.scores[post.id],
                      style.labels.length,
                      label,
                      score,
                    ),
                  },
                }))
              }
            />
          ) : (
            <View
              accessibilityRole="radiogroup"
              style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}
            >
              {(style?.labels ?? []).map((label, group) => {
                const selected = draft.groups[post.id] === group;
                return (
                  <Chip
                    key={label}
                    label={label}
                    accessibilityRole="radio"
                    selected={selected}
                    onPress={() =>
                      setDraft((current) => {
                        const { [post.id]: _old, ...groups } = current.groups;
                        return {
                          ...current,
                          groups: selected ? groups : { ...groups, [post.id]: group },
                        };
                      })
                    }
                    testID={`group-${group}-${post.id}`}
                  />
                );
              })}
            </View>
          )}
        </DishValueCard>
      ))}
    </>
  );

  return (
    <ProfileScreenShell
      title={title}
      titleNode={<RankingTitle isSelf={false} subject={title} />}
      testID="rank-food-screen"
      keyboardAvoiding
      headerLeft={
        <CircularGlassButton
          icon="close"
          accessibilityLabel="Close"
          onPress={() => navigation.goBack()}
          testID="rank-food-close"
        />
      }
      headerRight={
        <Button
          label="Save"
          size="sm"
          fullWidth={false}
          disabled={!isDirty}
          loading={isSaving}
          onPress={() => void save()}
          testID="rank-food-save"
        />
      }
    >
      {body}
    </ProfileScreenShell>
  );
}
