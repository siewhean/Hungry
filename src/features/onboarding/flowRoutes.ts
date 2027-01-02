import { FEATURE_FLAGS } from "@/constants/featureFlags";
import type { OnboardingFlowScreen } from "./onboardingFlow";

/**
 * The 14 routes of the default first-run flow, in progress order. OnboardingAreas is not one of
 * them: the area is chosen on the meal times page, and Settings opens the areas page on its own.
 */
export const SLIDER_FLOW_ROUTES = [
  "OnboardingWelcome",
  "OnboardingName",
  "LocationPermission",
  "OnboardingMealTimes",
  "OnboardingPalateIntro",
  "DietaryPreferences",
  "OnboardingDishGrid",
  "OnboardingPrice",
  "FoodOpenness",
  "OnboardingSwipe",
  "OnboardingLoading",
  "OnboardingResults",
  "OnboardingMealPicks",
  "OnboardingAuth",
] as const;

export type SliderFlowRoute = (typeof SLIDER_FLOW_ROUTES)[number];

/** Today's flow (flag off): welcome, location, taste quiz, dietary, openness, result. */
const LEGACY_NEXT = {
  OnboardingWelcome: "LocationPermission",
  LocationPermission: "TasteQuiz",
  ManualLocationPicker: "TasteQuiz",
  TasteQuiz: "DietaryPreferences",
  DietaryPreferences: "FoodOpenness",
  FoodOpenness: "TasteProfileResult",
} as const;

type LegacyFrom = keyof typeof LEGACY_NEXT;
export type FlowFromRoute = LegacyFrom | SliderFlowRoute;

type NextRoute<From extends FlowFromRoute> = From extends LegacyFrom
  ? (typeof LEGACY_NEXT)[From] | SliderFlowRoute
  : SliderFlowRoute;

/**
 * The route after this one. With the slider flow off it is today's order; with it on it is the next
 * route in SLIDER_FLOW_ROUTES. The manual area picker counts as the location step.
 */
export function nextOnboardingRoute<From extends FlowFromRoute>(
  from: From,
  sliderFlow: boolean = FEATURE_FLAGS.sliderOnboardingEnabled,
): NextRoute<From> {
  if (!sliderFlow) {
    const legacy = (LEGACY_NEXT as Record<string, string | undefined>)[from];
    if (legacy) return legacy as NextRoute<From>;
  }
  const position = from === "ManualLocationPicker" ? "LocationPermission" : from;
  const index = SLIDER_FLOW_ROUTES.indexOf(position as SliderFlowRoute);
  // A stale navigation event from the retired taste step still lands on Dietary.
  if (from === "TasteQuiz") return "DietaryPreferences" as NextRoute<From>;
  const next = SLIDER_FLOW_ROUTES[Math.min(SLIDER_FLOW_ROUTES.length - 1, index + 1)]!;
  return next as NextRoute<From>;
}

/** The progress screen of each first-run route. */
const SCREEN_OF_ROUTE: Record<SliderFlowRoute, OnboardingFlowScreen> = {
  OnboardingWelcome: "splash",
  OnboardingName: "name",
  LocationPermission: "location",
  OnboardingMealTimes: "meal-times",
  OnboardingPalateIntro: "palate-intro",
  DietaryPreferences: "dietary",
  OnboardingDishGrid: "dish-grid",
  OnboardingPrice: "price",
  FoodOpenness: "openness",
  OnboardingSwipe: "swipe",
  OnboardingLoading: "loading",
  OnboardingResults: "results",
  OnboardingMealPicks: "meal-picks",
  OnboardingAuth: "account",
};

export function flowScreenForRoute(route: SliderFlowRoute): OnboardingFlowScreen {
  return SCREEN_OF_ROUTE[route];
}
