import { createClientReviewId } from "@/features/review/reviewDraft";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import { recordOnboardingFeedbackBatch } from "@/lib/services/waveAccountOperations";
import { useOnboardingAnswersStore, type OnboardingBatch } from "@/store/useOnboardingAnswersStore";
import { MEAL_KEYS, type MealTimes } from "./mealTimes";

type Preferences = { usualAreaIds: string[]; mealTimes: MealTimes };
type SyncBatch = (userId: string, batch: OnboardingBatch | null) => Promise<Preferences>;

export async function syncOnboardingBatch(
  userId: string,
  batch: OnboardingBatch | null,
  recordBatch: typeof recordOnboardingFeedbackBatch = recordOnboardingFeedbackBatch,
): Promise<Preferences> {
  if (getServiceProvider().mode === "mock") {
    const state = useOnboardingAnswersStore.getState();
    return { usualAreaIds: state.usualAreaIds, mealTimes: state.mealTimes };
  }

  const data = await recordBatch({
    user_id: userId,
    batch_id: batch?.id,
    usual_areas: batch?.usualAreaIds,
    meal_times: batch?.mealTimes,
    liked: batch?.liked,
    passed: batch?.passed,
  });
  if (!data || !Array.isArray(data.usual_areas) || !data.meal_times) {
    throw new Error("The account service did not return meal and area preferences.");
  }
  const mealTimes: MealTimes = {};
  for (const key of MEAL_KEYS) {
    const time: unknown = data.meal_times[key];
    if (typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) mealTimes[key] = time;
  }
  return {
    usualAreaIds: data.usual_areas.filter((id: unknown): id is string => typeof id === "string"),
    mealTimes,
  };
}

const inFlight = new Map<string, Promise<void>>();

export function flushOnboardingAnswers(
  userId: string,
  registerAlerts?: (options: { askPermission: boolean }) => Promise<boolean>,
  syncBatch: SyncBatch = syncOnboardingBatch,
): Promise<void> {
  const pending = inFlight.get(userId);
  if (pending) return pending;
  const task = runFlush(userId, registerAlerts, syncBatch).finally(() => inFlight.delete(userId));
  inFlight.set(userId, task);
  return task;
}

async function runFlush(
  userId: string,
  registerAlerts: Parameters<typeof flushOnboardingAnswers>[1],
  syncBatch: SyncBatch,
): Promise<void> {
  let state = useOnboardingAnswersStore.getState();
  if (state.preferencesUserId && state.preferencesUserId !== userId) {
    // Account switching cannot inherit the previous diner's pending writes.
    state.reset();
    state = useOnboardingAnswersStore.getState();
  }

  if (state.preferencesUserId !== userId) {
    useOnboardingAnswersStore.setState({ preferencesUserId: userId });
  }
  const { likedDishIds, passedDishIds, preferencesDirty, wantsMealPicks } = state;
  const hasDraft = likedDishIds.length > 0 || passedDishIds.length > 0 || preferencesDirty;
  const batch =
    state.pendingBatch ??
    (hasDraft
      ? {
          id: createClientReviewId(),
          userId,
          liked: likedDishIds,
          passed: passedDishIds,
          ...(preferencesDirty
            ? { usualAreaIds: state.usualAreaIds, mealTimes: state.mealTimes }
            : {}),
        }
      : null);

  if (batch && !state.pendingBatch) {
    // Persist the immutable payload before sending it. New answers remain separate from retries.
    useOnboardingAnswersStore.setState({
      pendingBatch: batch,
      likedDishIds: [],
      passedDishIds: [],
      preferencesDirty: false,
    });
  }

  try {
    const preferences = await syncBatch(userId, batch);
    state = useOnboardingAnswersStore.getState();
    if (state.preferencesUserId !== userId) return;
    useOnboardingAnswersStore.setState({
      pendingBatch: null,
      ...(state.preferencesDirty ? {} : preferences),
    });
  } catch (error) {
    reportError(error, { area: "onboarding_flush_feedback" });
    return;
  }

  if (wantsMealPicks) {
    try {
      const register =
        registerAlerts ?? (await import("@/lib/notifications/push")).registerForStallAlerts;
      if (await register({ askPermission: false })) {
        if (useOnboardingAnswersStore.getState().preferencesUserId !== userId) return;
        await getHungryService().push.updatePreferences({
          mealtimeSuggestions: true,
          pushEnabled: true,
        });
      }
      if (useOnboardingAnswersStore.getState().preferencesUserId === userId) {
        useOnboardingAnswersStore.getState().setWantsMealPicks(false);
      }
    } catch (error) {
      reportError(error, { area: "onboarding_flush_meal_picks" });
    }
  }
}
