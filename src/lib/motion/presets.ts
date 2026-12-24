import { Easing, ReduceMotion } from "react-native-reanimated";

/** Primary UI ease-out curve: fast response at touch start, smooth settle. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** Sheet & drawer transition curve aligned with iOS modal presentation timing. */
export const EASE_DRAWER = Easing.bezier(0.32, 0.72, 0, 1);

/** Canonical tactile press scale and asymmetric timings. */
export const PRESS_SCALE = 0.97;
export const PRESS_IN_MS = 100;
export const PRESS_OUT_MS = 160;
export const PRESS_MS = 120;

export const STEP_MS = 200;
export const REDUCED_FADE_MS = 150;

/** Critically damped spring for settled UI transitions (tabs, sheets, cards). */
export const SPRING_DEFAULT = {
  dampingRatio: 1.0,
  duration: 280,
  reduceMotion: ReduceMotion.System,
} as const;

/** Snappy critically damped spring for segmented pills and compact toggles. */
export const SPRING_SNAPPY = {
  dampingRatio: 1.0,
  duration: 220,
  reduceMotion: ReduceMotion.System,
} as const;

/** Slightly lively spring for velocity-driven gesture flicks & swipes. */
export const SPRING_FLICK = {
  dampingRatio: 0.85,
  duration: 280,
  reduceMotion: ReduceMotion.System,
} as const;
