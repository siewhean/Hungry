import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { View } from "react-native";

import { AccessibleImage, AppText, Button, EmptyState, Screen, Skeleton } from "@/components/ui";
import { getDiscoverCardImage, getDishImageCandidates } from "@/features/discover/bites";
import { useDiscoverFeed } from "@/features/discover/useDiscoverFeed";
import { recordQuizResponse } from "@/features/profile/pendingQuizResponse";
import {
  adaptiveStateToTasteVector,
  createInitialAdaptiveState,
  DEFAULT_ADAPTIVE_CONFIG,
  selectNextAdaptiveDish,
  updateAdaptiveState,
  type AdaptiveUserState,
  type SwipeAction,
} from "@/lib/ai/adaptiveTasteEngine";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";

const QUESTION_LIMIT = 10;
const MIN_DIRECTIONAL_ANSWERS = 3;
const QUIZ_CONFIG = { ...DEFAULT_ADAPTIVE_CONFIG, totalQuestions: QUESTION_LIMIT };

export function AdaptiveTasteQuizScreen() {
  const navigation = useNavigation();
  const { areaDishPool, isSupabaseDiscoveryFeedLoading } = useDiscoverFeed();
  const { radii, spacing } = useHungryTheme();
  const profile = useProfileStore((state) => state.profile);
  const isSignedIn = useSessionStore((state) => state.isAuthenticated);
  const accountId = useSessionStore((state) => state.authenticatedUserId);
  const [startingAccount] = useState(accountId);
  const canAnswer = isSignedIn && accountId === startingAccount;
  const [completed, setCompleted] = useState(false);
  // The finished quiz stays here until the account has it, so a failed save can be tried again.
  const [finished, setFinished] = useState<{
    state: AdaptiveUserState;
    status: "saving" | "failed";
  }>();
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const [state, setState] = useState(() =>
    createInitialAdaptiveState(profile.tasteVector, QUIZ_CONFIG),
  );
  const [failedImage, setFailedImage] = useState<string>();
  const answered = useRef(new Set<string>());
  const itemNumber = state.seenDishIds.length + 1;
  const dishPool = useMemo(
    () => [...new Map(areaDishPool.map((dish) => [dish.id, dish])).values()],
    [areaDishPool],
  );
  const selection = useMemo(
    () =>
      itemNumber <= QUESTION_LIMIT
        ? selectNextAdaptiveDish(dishPool, state, profile.dietaryPreferences, itemNumber, {
            config: QUIZ_CONFIG,
          })
        : null,
    [dishPool, itemNumber, profile.dietaryPreferences, state],
  );

  const save = async (result: AdaptiveUserState) => {
    setFinished({ state: result, status: "saving" });
    const vector = adaptiveStateToTasteVector(result);
    const isSaved = await useProfileStore.getState().setTasteVector(vector);
    // Another account signed in meanwhile: these answers are not theirs.
    if (useSessionStore.getState().authenticatedUserId !== startingAccount) return;
    if (!isSaved) {
      if (isMounted.current) setFinished({ state: result, status: "failed" });
      return;
    }
    useSessionStore.getState().setSkippedTasteQuiz(false);
    recordQuizResponse(
      {
        flowMode: "profile",
        method: "adaptive_v2",
        actions: result.history.map(({ dishId, action: choice }) => ({ dishId, choice })),
        tasteSkipped: false,
      },
      vector,
    );
    useUIStore.getState().showToast({ message: "Taste profile updated.", tone: "success" });
    if (isMounted.current) navigation.goBack();
  };

  const answer = (action: SwipeAction) => {
    if (!selection || !canAnswer || answered.current.has(selection.dish.id)) return;
    answered.current.add(selection.dish.id);
    const next = updateAdaptiveState(
      state,
      selection.dish,
      action,
      {
        phase: selection.phase,
        questionIndex: itemNumber,
      },
      QUIZ_CONFIG,
    );
    setState(next);
    const remaining =
      itemNumber < QUESTION_LIMIT &&
      selectNextAdaptiveDish(dishPool, next, profile.dietaryPreferences, itemNumber + 1, {
        config: QUIZ_CONFIG,
      });
    if (remaining) return;
    if (next.updateCount >= MIN_DIRECTIONAL_ANSWERS) {
      void save(next);
      return;
    }
    setCompleted(true);
  };

  if (finished && canAnswer) {
    return (
      <Screen title="Taste quiz">
        {finished.status === "saving" ? (
          <AppText accessibilityLiveRegion="polite">Saving your answers...</AppText>
        ) : (
          <EmptyState
            kind="error"
            title="Couldn't save your answers"
            body="Your answers are still here. Check your connection and try again."
            ctaLabel="Try again"
            onPress={() => void save(finished.state)}
          />
        )}
      </Screen>
    );
  }

  if (!selection || !canAnswer || completed) {
    return (
      <Screen title="Taste quiz">
        {isSupabaseDiscoveryFeedLoading && !completed && canAnswer ? (
          <Skeleton height={120} width="100%" />
        ) : (
          <EmptyState
            kind="error"
            title={completed ? "Quiz complete" : "Quiz unavailable"}
            body={
              completed
                ? "Answer at least three dishes to update your Taste Card."
                : "Come back when dishes are available for your preferences."
            }
            ctaLabel="Back to browsing"
            onPress={() => navigation.goBack()}
          />
        )}
      </Screen>
    );
  }

  const dish = dishPool.find((candidate) => candidate.id === selection.dish.id);
  const imageUrl = dish ? getDiscoverCardImage(getDishImageCandidates(dish)).imageUrl : "";
  return (
    <Screen title="Taste quiz" contentContainerStyle={{ gap: spacing[4] }}>
      <AppText variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">
        {itemNumber} of {QUESTION_LIMIT}
      </AppText>
      <View style={{ gap: spacing[2] }}>
        {imageUrl && imageUrl !== failedImage ? (
          <AccessibleImage
            source={{ uri: imageUrl }}
            style={{ width: "100%", aspectRatio: 1.5, borderRadius: radii.lg }}
            contentFit="cover"
            decorative
            onError={() => setFailedImage(imageUrl)}
          />
        ) : null}
        <AppText variant="h2" accessibilityRole="header">
          {selection.dish.name}
        </AppText>
        <AppText variant="bodySmall" tone="secondary">
          {selection.dish.venueName}
        </AppText>
      </View>
      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        <View style={{ flex: 1 }}>
          <Button label="Not for me" variant="secondary" onPress={() => answer("dislike")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="I'd eat this" onPress={() => answer("like")} />
        </View>
      </View>
      <Button label="Skip" variant="ghost" onPress={() => answer("skip")} />
    </Screen>
  );
}
