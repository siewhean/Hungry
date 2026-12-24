import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { MascotLine } from "@/components/onboarding/MascotLine";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import {
  AppSymbol,
  AppText,
  Button,
  Card,
  PressableScale,
  StaggeredEntrance,
} from "@/components/ui";
import {
  forgetPendingDishSave,
  getPendingDishSaveIds,
  rememberPendingDishSave,
} from "@/features/auth/pendingDishSave";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { dishReasonChips } from "@/features/onboarding/dishFit";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { resultDishes } from "@/features/onboarding/onboardingDeck";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { isDishSuppressedByPreferenceV3, scoreDishV3 } from "@/lib/ai/preferenceEngineV3";
import { selectHaptic, tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { getDataRepository } from "@/lib/services/serviceProvider";
import { getEffectiveLocation, useLocationStore } from "@/store/useLocationStore";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { usePreferenceV3Store } from "@/store/usePreferenceV3Store";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { ResultDishPhoto } from "./ResultDishCard";
import { resultDistanceLabel } from "./resultDistance";
import { loadOnboardingDishPool } from "./tastePicks";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingResults">;
type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; dishes: DishDetail[] };

/** The three best fits from the launch area. */
export function OnboardingResultsScreen({ navigation }: Props) {
  useOnboardingScreenViewed("results");
  const { palette, radii, spacing } = useHungryTheme();
  const tasteVector = useProfileStore((state) => state.profile.tasteVector);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const isAuthenticated = useSessionStore((s) => s.isAuthenticated);
  const favouriteDishIds = useProfileStore((s) => s.profile.favouriteDishIds);
  const toggleFavourite = useProfileStore((s) => s.toggleFavourite);
  const [pendingSavedIds, setPendingSavedIds] = useState<string[]>(() => getPendingDishSaveIds());

  const toggleSaveResultDish = (dish: DishDetail) => {
    selectHaptic();
    if (isAuthenticated) {
      void toggleFavourite(dish);
      return;
    }
    const alreadySaved = pendingSavedIds.includes(dish.id);
    if (alreadySaved) {
      forgetPendingDishSave(dish.id);
      setPendingSavedIds((prev) => prev.filter((id) => id !== dish.id));
    } else {
      rememberPendingDishSave(dish);
      setPendingSavedIds((prev) => [...prev, dish.id]);
    }
  };

  useEffect(() => {
    let active = true;
    loadOnboardingDishPool()
      .then((pool) => {
        if (!active) return;
        const { likedDishIds, passedDishIds } = useOnboardingAnswersStore.getState();
        const v3State = usePreferenceV3Store.getState().state;
        const unsuppressed = pool.filter((dish) => !isDishSuppressedByPreferenceV3(v3State, dish));
        const rankedPool = unsuppressed.sort(
          (left, right) =>
            scoreDishV3(v3State, right).finalScore - scoreDishV3(v3State, left).finalScore,
        );
        setState({
          status: "ready",
          dishes: resultDishes(rankedPool, { liked: likedDishIds, passed: passedDishIds }),
        });
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "OnboardingResults", action: "load_dishes" });
        if (active) setState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const dishes = state.status === "ready" ? state.dishes : [];
  const distanceFor = (dish: DishDetail) => {
    const { coordinate, isApproximate } = getEffectiveLocation(useLocationStore.getState());
    if (isApproximate) return undefined;
    return resultDistanceLabel(coordinate, dish, (venueId) =>
      getDataRepository().getVenueById(venueId),
    );
  };

  return (
    <OnboardingFrame
      screen="results"
      onBack={() => navigation.goBack()}
      footer={
        <Button
          label="Continue"
          onPress={() => {
            tapHaptic();
            navigation.navigate(nextOnboardingRoute("OnboardingResults", true));
          }}
        />
      }
    >
      <MascotLine
        pose={dishes.length ? "celebrate" : "clipboard"}
        lineId="results"
        text={
          state.status === "loading"
            ? "Finding your first picks."
            : dishes.length > 0
              ? "Here is what I would eat first."
              : "Your picks will show up on Home."
        }
      />
      {state.status === "loading" ? (
        <View
          accessible
          accessibilityLabel="Loading your picks"
          style={{ alignItems: "center", padding: spacing[6] }}
        >
          <ActivityIndicator color={palette.orange} />
        </View>
      ) : null}
      {state.status === "error" ? (
        <View style={{ alignItems: "flex-start", gap: spacing[2] }}>
          <AppText variant="bodySmall" tone="secondary">
            {"We couldn't load dishes right now. You'll still see picks on Home."}
          </AppText>
          <Button
            label="Try again"
            variant="secondary"
            fullWidth={false}
            onPress={() => {
              setState({ status: "loading" });
              setAttempt((count) => count + 1);
            }}
          />
        </View>
      ) : null}
      {state.status === "ready" && dishes.length === 0 ? (
        <AppText variant="bodySmall" tone="secondary">
          No picks match your preferences yet. You can continue to Home.
        </AppText>
      ) : null}

      {dishes.length > 0 ? (
        <AppText variant="bodySmall" tone="secondary">
          From Jurong West, where Hungry starts.
        </AppText>
      ) : null}

      {dishes.map((dish, index) => {
        const lead = index === 0;
        const reasons = dishReasonChips(dish.tasteVector, tasteVector);
        const price = formatDishPrice(dish);
        const detail = [
          dish.venueName,
          price === "Price not listed" ? undefined : price,
          distanceFor(dish),
        ]
          .filter(Boolean)
          .join(" · ");
        const isSaved = isAuthenticated
          ? favouriteDishIds.includes(dish.id)
          : pendingSavedIds.includes(dish.id);
        return (
          <StaggeredEntrance key={dish.id} index={index}>
            <Card
              style={{
                borderRadius: radii.lg,
                flexDirection: lead ? "column" : "row",
                overflow: "hidden",
                padding: 0,
              }}
            >
              <View style={lead ? undefined : { width: 104 }}>
                <ResultDishPhoto dish={dish} height={lead ? 180 : 104} />
              </View>
              <View
                style={{
                  flex: lead ? undefined : 1,
                  gap: spacing[1],
                  justifyContent: "center",
                  padding: spacing[3],
                }}
              >
                <AppText
                  variant={lead ? "h2" : "bodyBold"}
                  numberOfLines={2}
                  // Clear of the save button.
                  style={lead ? undefined : { paddingRight: 40 }}
                >
                  {dish.name}
                </AppText>
                <AppText variant="bodySmall" tone="secondary" numberOfLines={2}>
                  {detail}
                </AppText>
                {lead && reasons.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1] }}>
                    {reasons.map((reason) => (
                      <View
                        key={reason}
                        style={{
                          backgroundColor: palette.orangeLight,
                          borderRadius: radii.pill,
                          paddingHorizontal: spacing[2],
                          paddingVertical: spacing[1],
                        }}
                      >
                        <AppText variant="micro">{reason}</AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={
                  isSaved ? `Remove ${dish.name} from saved` : `Save ${dish.name}`
                }
                testID={`onboarding-result-save-${dish.id}`}
                onPress={() => toggleSaveResultDish(dish)}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.surface,
                  borderRadius: radii.pill,
                  height: 38,
                  justifyContent: "center",
                  position: "absolute",
                  right: spacing[2],
                  top: spacing[2],
                  width: 38,
                }}
              >
                <AppSymbol
                  name={isSaved ? "saved" : "save"}
                  size={18}
                  color={isSaved ? palette.orangeText : palette.textSecondary}
                />
              </PressableScale>
            </Card>
          </StaggeredEntrance>
        );
      })}
    </OnboardingFrame>
  );
}
