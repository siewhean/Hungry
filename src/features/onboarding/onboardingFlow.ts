import type { TasteKey } from "@/types/domain";
import { TASTE_SLIDER_ORDER } from "./tasteSliderStops";

/**
 * Every screen of the new first-run flow, in order. One progress bar runs across all of them, so
 * the position of a screen is its place in this list. Splash is screen 1 and the account is last.
 */
export const ONBOARDING_FLOW = [
  "splash",
  "name",
  "location",
  "meal-times",
  "palate-intro",
  "dietary",
  "dish-grid",
  "price",
  "openness",
  "swipe",
  "loading",
  "results",
  "meal-picks",
  "account",
] as const;

type RetiredOnboardingScreen = `taste-${TasteKey}` | "palate-reveal" | "areas";

export type OnboardingFlowScreen = (typeof ONBOARDING_FLOW)[number] | RetiredOnboardingScreen;

const RETIRED_TASTE_FLOW: readonly OnboardingFlowScreen[] = [
  "splash",
  "name",
  "location",
  "areas",
  "meal-times",
  "palate-intro",
  ...TASTE_SLIDER_ORDER.map(tasteFlowScreen),
  "palate-reveal",
  "dietary",
  "dish-grid",
  "price",
  "openness",
  "swipe",
  "loading",
  "results",
  "meal-picks",
  "account",
];

export const ONBOARDING_FLOW_LENGTH = ONBOARDING_FLOW.length;

/** The flow id of the slider question for a taste. */
export function tasteFlowScreen(key: TasteKey): OnboardingFlowScreen {
  return `taste-${key}` as OnboardingFlowScreen;
}

/** The flow id of the nth taste question (0 to 5). */
export function tasteFlowScreenAt(index: number): OnboardingFlowScreen {
  const key = TASTE_SLIDER_ORDER[Math.max(0, Math.min(TASTE_SLIDER_ORDER.length - 1, index))]!;
  return tasteFlowScreen(key);
}

/** The current first-run step, or the original progress for archived taste screens. */
export function flowPosition(screen: OnboardingFlowScreen): { current: number; total: number } {
  const current = ONBOARDING_FLOW.findIndex((item) => item === screen);
  if (current >= 0) return { current: current + 1, total: ONBOARDING_FLOW_LENGTH };
  return { current: RETIRED_TASTE_FLOW.indexOf(screen) + 1, total: RETIRED_TASTE_FLOW.length };
}

/** 0 to 1: how much of the single progress bar is filled on this screen. */
export function flowProgressFraction(screen: OnboardingFlowScreen): number {
  const { current, total } = flowPosition(screen);
  return current / total;
}
