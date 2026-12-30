import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, View } from "react-native";
import { Heart, X } from "@/components/ui/appSymbolIcons";

import { Mascot } from "@/components/onboarding/Mascot";
import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { TypingText } from "@/components/onboarding/TypingText";
import { AppSymbol, AppText, Badge, Button, PressableScale } from "@/components/ui";
import { formatDishPrice } from "@/features/detail/dishPrice";
import { dishFitChips } from "@/features/onboarding/dishFit";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { swipeDishes } from "@/features/onboarding/onboardingDeck";
import { useOnboardingScreenViewed } from "@/features/onboarding/useOnboardingScreenViewed";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { confirmHaptic, selectHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { useOnboardingAnswersStore } from "@/store/useOnboardingAnswersStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { DishDetail } from "@/types/domain";
import type { OnboardingStackParamList } from "./OnboardingStack";
import { ResultDishPhoto } from "./ResultDishCard";
import { loadOnboardingDishPool } from "./tastePicks";

type Props = NativeStackScreenProps<OnboardingStackParamList, "OnboardingSwipe">;
type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; deck: DishDetail[] };

/** Pull past this many pixels and letting go counts as a choice. */
const SWIPE_DISTANCE = 100;
const FLY_OFF_DISTANCE = 420;
const FLY_OFF_MS = 180;

/**
 * Screen 11: five live Singapore dishes on a dark stacked deck. Swipe right to like, left to
 * pass; buttons do the same.
 */
export function OnboardingSwipeScreen({ navigation }: Props) {
  useOnboardingScreenViewed("swipe");
  const { palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const tasteVector = useProfileStore((state) => state.profile.tasteVector);
  const [state, setState] = useState<LoadState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [index, setIndex] = useState(0);
  const [heartCount, setHeartCount] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const busyRef = useRef(false);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    loadOnboardingDishPool()
      .then((pool) => {
        if (!active) return;
        const liked = useOnboardingAnswersStore.getState().likedDishIds;
        setState({ status: "ready", deck: swipeDishes(pool, liked) });
        setIndex(0);
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "OnboardingSwipe", action: "load_dishes" });
        if (active) setState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const deck = state.status === "ready" ? state.deck : [];
  const dish = deck[index];
  const nextDish = deck[index + 1];
  const next = () => navigation.navigate(nextOnboardingRoute("OnboardingSwipe", true));

  const decide = (liked: boolean) => {
    if (!dish || busyRef.current) return;
    busyRef.current = true;
    if (liked) confirmHaptic();
    else selectHaptic();
    useOnboardingAnswersStore.getState().recordSwipe(dish.id, liked);
    if (liked) setHeartCount((count) => count + 1);
    const finish = () => {
      x.setValue(0);
      busyRef.current = false;
      if (index + 1 >= deck.length) next();
      else setIndex(index + 1);
    };
    if (reduceMotion) {
      finish();
      return;
    }
    Animated.timing(x, {
      toValue: liked ? FLY_OFF_DISTANCE : -FLY_OFF_DISTANCE,
      duration: FLY_OFF_MS,
      useNativeDriver: true,
    }).start(finish);
  };

  const decideRef = useRef(decide);
  decideRef.current = decide;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event, gesture) => x.setValue(gesture.dx),
        onPanResponderRelease: (_event, gesture) => {
          // Apple momentum projection: (v_px_per_sec / 1000) * d / (1 - d), d = 0.992.
          const decelerationRate = 0.992;
          const projectedX = gesture.dx + (gesture.vx * decelerationRate) / (1 - decelerationRate);
          if (projectedX > SWIPE_DISTANCE) decideRef.current(true);
          else if (projectedX < -SWIPE_DISTANCE) decideRef.current(false);
          else
            Animated.spring(x, {
              toValue: 0,
              damping: 26,
              stiffness: 260,
              useNativeDriver: true,
            }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(x, {
            toValue: 0,
            damping: 26,
            stiffness: 260,
            useNativeDriver: true,
          }).start();
        },
      }),
    [x],
  );

  const chips = dish ? dishFitChips(dish.tasteVector, tasteVector) : [];
  const priceLabel = dish ? formatDishPrice(dish) : "";
  const rotate = x.interpolate({
    inputRange: [-200, 0, 200],
    outputRange: ["-9deg", "0deg", "9deg"],
  });
  const likeOpacity = x.interpolate({
    inputRange: [20, 110],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });
  const passOpacity = x.interpolate({
    inputRange: [-110, -20],
    outputRange: [1, 0],
    extrapolate: "clamp",
  });
  const nextScale = x.interpolate({
    inputRange: [-180, 0, 180],
    outputRange: [1, 0.94, 1],
    extrapolate: "clamp",
  });
  const nextTranslateY = x.interpolate({
    inputRange: [-180, 0, 180],
    outputRange: [0, 12, 0],
    extrapolate: "clamp",
  });

  return (
    <OnboardingFrame
      screen="swipe"
      variant="dark"
      scroll={false}
      headerTitle="Dishes near you"
      headerRight={
        dish ? (
          <AppText
            variant="micro"
            accessibilityLiveRegion="polite"
            style={{ color: palette.inverseTextSecondary, fontVariant: ["tabular-nums"] }}
          >
            {`Dish ${index + 1} of ${deck.length}`}
          </AppText>
        ) : undefined
      }
      onBack={() => navigation.goBack()}
      footer={
        <Button
          label="Skip for now"
          variant="ghost"
          onPress={next}
          style={{ backgroundColor: "transparent" }}
        />
      }
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2.5] }}>
        <Mascot pose="thinking" reactionKey={heartCount} size={42} />
        <View style={{ flex: 1 }}>
          <TypingText
            lineId="swipe"
            text="Would you eat this?"
            variant="body"
            style={{ color: palette.white }}
          />
        </View>
      </View>

      {state.status === "loading" ? (
        <View
          accessible
          accessibilityLabel="Loading dishes for you"
          style={{ alignItems: "center", flex: 1, justifyContent: "center" }}
        >
          <ActivityIndicator color={palette.orange} size="large" />
        </View>
      ) : null}

      {state.status === "error" ? (
        <View
          style={{ alignItems: "flex-start", flex: 1, gap: spacing[3], justifyContent: "center" }}
        >
          <AppText variant="bodySmall" style={{ color: palette.inverseTextSecondary }}>
            {"We couldn't load dishes right now. You can skip this and still get picks later."}
          </AppText>
          <Button
            label="Try again"
            variant="secondary"
            fullWidth={false}
            onPress={() => setAttempt((count) => count + 1)}
          />
        </View>
      ) : null}

      {state.status === "ready" && !dish ? (
        <View style={{ flex: 1, gap: spacing[3], justifyContent: "center" }}>
          <AppText variant="bodySmall" style={{ color: palette.inverseTextSecondary }}>
            No more dishes to rate yet. More appear on Home as stalls add them.
          </AppText>
          <Button label="Continue" onPress={next} />
        </View>
      ) : null}

      {dish ? (
        <View style={{ flex: 1, justifyContent: "space-between", paddingVertical: spacing[1] }}>
          {/* Stacked 2-card deck */}
          <View style={{ flex: 1, justifyContent: "center", position: "relative" }}>
            {nextDish ? (
              <Animated.View
                pointerEvents="none"
                style={{
                  backgroundColor: palette.surface,
                  borderRadius: radii.xl + 4,
                  overflow: "hidden",
                  position: "absolute",
                  left: 0,
                  right: 0,
                  opacity: 0.9,
                  transform: [
                    { scale: nextScale },
                    { translateY: nextTranslateY },
                    { rotate: "-2deg" },
                  ],
                }}
              >
                <ResultDishPhoto dish={nextDish} height={260} />
                <View style={{ gap: spacing[1], padding: spacing[4] }}>
                  <AppText variant="h2" numberOfLines={2}>
                    {nextDish.name}
                  </AppText>
                  <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                    {nextDish.venueName}
                  </AppText>
                </View>
              </Animated.View>
            ) : null}

            <Animated.View
              {...pan.panHandlers}
              style={{
                backgroundColor: palette.surface,
                borderRadius: radii.xl + 4,
                overflow: "hidden",
                boxShadow: "0px 16px 36px rgba(0, 0, 0, 0.36)",
                transform: [{ translateX: x }, { rotate }],
              }}
            >
              <View style={{ position: "relative" }}>
                <ResultDishPhoto dish={dish} height={260} />
                <Animated.View
                  pointerEvents="none"
                  style={{
                    borderColor: palette.success,
                    borderRadius: radii.md,
                    borderWidth: 3,
                    left: spacing[4],
                    opacity: likeOpacity,
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[1],
                    position: "absolute",
                    top: spacing[4],
                    transform: [{ rotate: "-12deg" }],
                  }}
                >
                  <AppText variant="h2" style={{ color: palette.success }}>
                    YUM
                  </AppText>
                </Animated.View>
                <Animated.View
                  pointerEvents="none"
                  style={{
                    borderColor: palette.error,
                    borderRadius: radii.md,
                    borderWidth: 3,
                    opacity: passOpacity,
                    paddingHorizontal: spacing[3],
                    paddingVertical: spacing[1],
                    position: "absolute",
                    right: spacing[4],
                    top: spacing[4],
                    transform: [{ rotate: "12deg" }],
                  }}
                >
                  <AppText variant="h2" style={{ color: palette.error }}>
                    PASS
                  </AppText>
                </Animated.View>
              </View>

              <View style={{ gap: spacing[1.5], padding: spacing[4] }}>
                <AppText variant="h2" numberOfLines={2}>
                  {dish.name}
                </AppText>
                <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
                  {[dish.venueName, priceLabel === "Price not listed" ? undefined : priceLabel]
                    .filter(Boolean)
                    .join(" · ")}
                </AppText>
                {chips.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[1] }}>
                    {chips.map((chip) => (
                      <Badge key={chip} label={chip} tone="orange" />
                    ))}
                  </View>
                ) : null}
              </View>
            </Animated.View>
          </View>

          <View style={{ alignItems: "center", gap: spacing[3], paddingTop: spacing[2] }}>
            <AppText variant="micro" style={{ color: palette.inverseTextMuted }}>
              Swipe right to like it, left to pass
            </AppText>
            <View style={{ flexDirection: "row", justifyContent: "center", gap: spacing[6] }}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Not for me, ${dish.name}`}
                onPress={() => decide(false)}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.inverseSurfaceSoft,
                  borderColor: palette.inverseIndicator,
                  borderRadius: radii.pill,
                  borderWidth: 1.5,
                  height: 64,
                  justifyContent: "center",
                  width: 64,
                }}
              >
                <AppSymbol name="xmark" fallback={X} size={28} color={palette.white} />
              </PressableScale>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Love it, ${dish.name}`}
                onPress={() => decide(true)}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.white,
                  borderRadius: radii.pill,
                  height: 64,
                  justifyContent: "center",
                  width: 64,
                }}
              >
                <AppSymbol
                  name="heart.fill"
                  fallback={Heart}
                  filled
                  size={28}
                  color={palette.orange}
                />
              </PressableScale>
            </View>
          </View>
        </View>
      ) : null}
    </OnboardingFrame>
  );
}
