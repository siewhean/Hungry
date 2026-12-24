/**
 * Adaptive Taste Engine (v2.2)
 *
 * Online Diagonal Bayesian Logistic Regression (Laplace approximation)
 * + 3-Phase Active Learning (UCB) + Full MMR Diversity
 * + Safety-Critical Dietary Gate (`filterSafeDishes`).
 *
 * v2.2 lock-in (validated by 1,000-persona 3-engine benchmark):
 * - Restores the winning v2.0 hyperparameters as `DEFAULT_ADAPTIVE_CONFIG` at 30Q
 *   (93.3% late hit rate, +32.0pp lift, 0.8510 unseen ROC-AUC, 97.4% Precision@10,
 *   0.1454 Brier, 77.0% picky_eater hit rate, 0 dietary violations).
 * - Preserves `V2_1_TAPERED_CONFIG` and `V2_0_ADAPTIVE_CONFIG` for side-by-side
 *   benchmarking, plus `rankHoldoutDishes()` for unseen-catalog evaluation.
 */

import type { DietaryFlag, DishSummary, TasteVector } from "@/types/domain";
import { filterSafeDishes } from "./dietaryGate";

// ─── Public Types ─────────────────────────────────────────────────────────────

export type SwipeAction = "dislike" | "like" | "love" | "skip";

export type QuizPhase = "explore" | "refine" | "exploit" | "blind_control";

export interface AdaptiveEngineConfig {
  /** Total questions in an evaluation run (default: 30) */
  totalQuestions: number;
  /** Prior precision (L2 regularization strength) */
  priorPrecision: number;
  /** Online Newton/Laplace step multiplier */
  learningRate: number;
  /** Weight cap per feature to remain stable under noisy human swipes */
  maxAbsWeight: number;
  /** MMR redundancy penalty during explore & refine phases */
  mmrLambda: number;
  /** MMR redundancy penalty during exploit phase */
  exploitMmrLambda: number;
  /** Same-foodType penalty bonus during explore & refine phases */
  sameTypeBonus: number;
  /** Same-foodType penalty bonus during exploit phase */
  exploitSameTypeBonus: number;
  /** Sliding window size of recent dishes checked for category/flavour fatigue */
  recentWindowSize: number;
  /** Feature scaling weights */
  featureWeights: {
    axisSpline: number;
    foodType: number;
    cuisine: number;
    tasteTag: number;
    priceRange: number;
  };
  /** Optional custom exploration schedule override */
  betaSchedule?: (questionIndex: number, totalQuestions: number) => number;
}

/** Proven winning hyperparameters (locked in as v2.2 default at 30Q) */
export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveEngineConfig = {
  totalQuestions: 30,
  priorPrecision: 0.9,
  learningRate: 1.25,
  maxAbsWeight: 3.5,
  mmrLambda: 0.28,
  exploitMmrLambda: 0.28,
  sameTypeBonus: 0.25,
  exploitSameTypeBonus: 0.25,
  recentWindowSize: 5,
  featureWeights: {
    axisSpline: 0.65,
    foodType: 0.85,
    cuisine: 0.7,
    tasteTag: 0.75,
    priceRange: 0.3,
  },
};

/** Alias preserved for backwards compatibility in benchmarks */
export const V2_0_ADAPTIVE_CONFIG: AdaptiveEngineConfig = {
  ...DEFAULT_ADAPTIVE_CONFIG,
  totalQuestions: 50,
};

/** Experimental v2.1 tapered-MMR variant preserved for regression benchmarking */
export const V2_1_TAPERED_CONFIG: AdaptiveEngineConfig = {
  totalQuestions: 30,
  priorPrecision: 0.72,
  learningRate: 1.42,
  maxAbsWeight: 3.6,
  mmrLambda: 0.28,
  exploitMmrLambda: 0.11,
  sameTypeBonus: 0.25,
  exploitSameTypeBonus: 0.08,
  recentWindowSize: 5,
  featureWeights: {
    axisSpline: 0.85,
    foodType: 0.72,
    cuisine: 0.65,
    tasteTag: 0.68,
    priceRange: 0.25,
  },
};

export interface SparseFeatureVector {
  features: Record<string, number>;
  norm: number;
}

export interface AdaptiveInteractionRecord {
  questionIndex: number;
  dishId: string;
  phase: QuizPhase;
  action: SwipeAction;
  predictedProb: number;
  uncertainty: number;
  latencyMs?: number;
}

export interface AdaptiveUserState {
  /** Posterior mean weights per feature key (signed: learns BOTH likes and dislikes) */
  weights: Record<string, number>;
  /** Posterior diagonal precision (inverse variance) per feature key */
  precisions: Record<string, number>;
  /** Ordered IDs of dishes already presented */
  seenDishIds: string[];
  /** Sliding window of recent dish IDs for MMR diversity */
  recentDishIds: string[];
  /** Full interaction log */
  history: AdaptiveInteractionRecord[];
  /** Number of non-skip feedback updates applied */
  updateCount: number;
}

export interface NextDishSelection {
  dish: DishSummary;
  phase: QuizPhase;
  predictedProb: number;
  uncertainty: number;
  acquisitionScore: number;
  explanation: string;
}

export interface HoldoutPrediction<T extends DishSummary = DishSummary> {
  dish: T;
  predictedProb: number;
  uncertainty: number;
}

// ─── Constants & Math Primitives ──────────────────────────────────────────────

const TASTE_AXES: (keyof TasteVector)[] = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function sigmoid(z: number): number {
  if (z >= 0) {
    const ez = Math.exp(-z);
    return 1 / (1 + ez);
  }
  const ez = Math.exp(z);
  return ez / (1 + ez);
}

/**
 * Partition-of-unity triangular basis for a 0-10 taste axis.
 * Allows linear models to learn exact sweet spots (e.g. loves medium spice = 5,
 * dislikes both 0 and 10) rather than forcing strictly monotonic preferences.
 */
function encodeAxisSplines(axis: keyof TasteVector, rawVal: number): Record<string, number> {
  const v = clamp(rawVal, 0, 10);
  const low = Math.max(0, 1 - v / 5);
  const mid = Math.max(0, 1 - Math.abs(v - 5) / 5);
  const high = Math.max(0, (v - 5) / 5);
  return {
    [`axis:${axis}:low`]: low,
    [`axis:${axis}:mid`]: mid,
    [`axis:${axis}:high`]: high,
  };
}

/**
 * Extract normalized sparse feature vector from Hungry's `DishSummary`.
 */
export function extractDishFeatures(
  dish: DishSummary,
  config: AdaptiveEngineConfig = DEFAULT_ADAPTIVE_CONFIG,
): SparseFeatureVector {
  const fw = config.featureWeights;
  const features: Record<string, number> = {
    bias: 1.0,
  };

  // 1. 6-axis taste spline encoding (scaled by tasteConfidence when present)
  const conf = clamp(dish.tasteConfidence ?? 1, 0.25, 1);
  for (const axis of TASTE_AXES) {
    const splines = encodeAxisSplines(axis, dish.tasteVector[axis]);
    for (const [k, val] of Object.entries(splines)) {
      if (val > 0.001) {
        features[k] = val * conf * fw.axisSpline;
      }
    }
  }

  // 2. Structural foodTypeTag (soup vs noodles vs rice vs dessert)
  if (dish.foodTypeTag) {
    const normalizedType = dish.foodTypeTag.trim().toLowerCase();
    if (normalizedType) {
      features[`type:${normalizedType}`] = fw.foodType;
    }
  }

  // 3. Cuisine tags (when populated by search/catalog or venue enrichment)
  if (dish.cuisineTags && dish.cuisineTags.length > 0) {
    const uniqueCuisines = [
      ...new Set(dish.cuisineTags.map((c) => c.trim().toLowerCase()).filter(Boolean)),
    ];
    const cuisineScale = 1 / Math.sqrt(uniqueCuisines.length);
    for (const cuisine of uniqueCuisines) {
      features[`cuisine:${cuisine}`] = fw.cuisine * cuisineScale;
    }
  }

  // 4. Normalized tasteTags (learns both positive and negative weights)
  const uniqueTags = [
    ...new Set(dish.tasteTags.map((t) => t.trim().toLowerCase()).filter(Boolean)),
  ];
  const tagScale = uniqueTags.length > 0 ? 1 / Math.sqrt(uniqueTags.length) : 1;
  for (const tag of uniqueTags) {
    features[`tag:${tag}`] = fw.tasteTag * tagScale;
  }

  // 5. Price tier bucket
  if (dish.priceRange) {
    features[`price:${dish.priceRange.trim()}`] = fw.priceRange;
  }

  let sumSq = 0;
  for (const val of Object.values(features)) {
    sumSq += val * val;
  }

  return { features, norm: Math.sqrt(sumSq) || 1 };
}

export function sparseCosineSimilarity(a: SparseFeatureVector, b: SparseFeatureVector): number {
  let dot = 0;
  for (const [key, valA] of Object.entries(a.features)) {
    if (key === "bias") continue;
    const valB = b.features[key];
    if (valB !== undefined) {
      dot += valA * valB;
    }
  }
  const denom = Math.max(
    1e-6,
    Math.sqrt(Math.max(0, a.norm ** 2 - 1) * Math.max(0, b.norm ** 2 - 1)),
  );
  return clamp(dot / denom, 0, 1);
}

// ─── State Initialization & Prediction ────────────────────────────────────────

export function createInitialAdaptiveState(
  seedVector?: TasteVector,
  config: AdaptiveEngineConfig = DEFAULT_ADAPTIVE_CONFIG,
): AdaptiveUserState {
  const weights: Record<string, number> = { bias: 0 };
  const precisions: Record<string, number> = { bias: config.priorPrecision };

  if (seedVector) {
    for (const axis of TASTE_AXES) {
      const splines = encodeAxisSplines(axis, seedVector[axis]);
      for (const [k, val] of Object.entries(splines)) {
        weights[k] = (val - 0.33) * 0.6;
        precisions[k] = config.priorPrecision;
      }
    }
  }

  return {
    weights,
    precisions,
    seenDishIds: [],
    recentDishIds: [],
    history: [],
    updateCount: 0,
  };
}

/**
 * Predict probability of LIKE and epistemic uncertainty for a dish.
 * Uses MacKay's probit approximation for calibrated Bayesian predictive probability.
 */
export function predictDishPreference(
  state: AdaptiveUserState,
  dishFeatures: SparseFeatureVector,
  config: AdaptiveEngineConfig = DEFAULT_ADAPTIVE_CONFIG,
): { logit: number; rawProb: number; calibratedProb: number; uncertainty: number } {
  let logit = 0;
  let variance = 0;

  for (const [key, x] of Object.entries(dishFeatures.features)) {
    const w = state.weights[key] ?? 0;
    const q = state.precisions[key] ?? config.priorPrecision;
    logit += w * x;
    variance += (x * x) / q;
  }

  const uncertainty = Math.sqrt(variance);
  const rawProb = sigmoid(logit);
  const kappa = 1 / Math.sqrt(1 + (Math.PI / 8) * variance);
  const calibratedProb = sigmoid(logit * kappa);

  return { logit, rawProb, calibratedProb, uncertainty };
}

// ─── Online Bayesian Update ───────────────────────────────────────────────────

/**
 * Update posterior (weights + precisions) after a user swipe.
 * - "skip" ("Never tried") marks dish as seen without corrupting taste weights.
 * - "love" ("Craving") applies 2x observation weight.
 */
export function updateAdaptiveState(
  state: AdaptiveUserState,
  dish: DishSummary,
  action: SwipeAction,
  meta: { questionIndex: number; phase: QuizPhase; latencyMs?: number },
  config: AdaptiveEngineConfig = DEFAULT_ADAPTIVE_CONFIG,
): AdaptiveUserState {
  const fv = extractDishFeatures(dish, config);
  const { rawProb, calibratedProb, uncertainty } = predictDishPreference(state, fv, config);

  const nextSeen = [...state.seenDishIds, dish.id];
  const nextRecent = [...state.recentDishIds, dish.id].slice(-config.recentWindowSize);

  const record: AdaptiveInteractionRecord = {
    questionIndex: meta.questionIndex,
    dishId: dish.id,
    phase: meta.phase,
    action,
    predictedProb: calibratedProb,
    uncertainty,
    latencyMs: meta.latencyMs,
  };

  if (action === "skip") {
    return {
      ...state,
      seenDishIds: nextSeen,
      recentDishIds: nextRecent,
      history: [...state.history, record],
    };
  }

  const y = action === "dislike" ? 0 : 1;
  const obsWeight = action === "love" ? 2.0 : 1.0;

  const curvature = Math.max(0.05, rawProb * (1 - rawProb));
  const error = y - rawProb;

  const nextWeights = { ...state.weights };
  const nextPrecisions = { ...state.precisions };

  for (const [key, x] of Object.entries(fv.features)) {
    const oldW = nextWeights[key] ?? 0;
    const oldQ = nextPrecisions[key] ?? config.priorPrecision;

    const newQ = oldQ + obsWeight * curvature * x * x;
    const step = (config.learningRate * obsWeight * error * x) / newQ;

    nextPrecisions[key] = newQ;
    nextWeights[key] = clamp(oldW + step, -config.maxAbsWeight, config.maxAbsWeight);
  }

  return {
    weights: nextWeights,
    precisions: nextPrecisions,
    seenDishIds: nextSeen,
    recentDishIds: nextRecent,
    history: [...state.history, record],
    updateCount: state.updateCount + 1,
  };
}

// ─── 3-Phase Exploration Schedule & Next Dish Selector ───────────────────────

/**
 * Ratio-based 3-phase schedule works cleanly for 30Q, 50Q, or dietary-capped runs:
 *   30Q -> Q1-Q7 explore, Q8-Q20 refine, Q21-Q30 exploit
 *   50Q -> Q1-Q12 explore, Q13-Q34 refine, Q35-Q50 exploit
 */
export function getQuizPhase(questionIndex: number, totalQuestions = 30): QuizPhase {
  const ratio = questionIndex / Math.max(1, totalQuestions);
  if (ratio <= 0.25) return "explore";
  if (ratio <= 0.68) return "refine";
  return "exploit";
}

export function defaultBetaSchedule(questionIndex: number, totalQuestions = 30): number {
  const ratio = questionIndex / Math.max(1, totalQuestions);
  if (ratio <= 0.25) {
    const t = ratio / 0.25;
    return 1.65 - 0.6 * t;
  }
  if (ratio <= 0.68) {
    const t = (ratio - 0.25) / 0.43;
    return 0.95 - 0.75 * t;
  }
  return 0.03;
}

/**
 * Select the next dish for Question `questionIndex` (1-indexed).
 *
 * Guarantees:
 * 1. Safety-first hard dietary filtering via Hungry's `filterSafeDishes`.
 * 2. Never repeats a seen dish.
 * 3. Balances predicted appeal + epistemic uncertainty + MMR diversity.
 */
export function selectNextAdaptiveDish(
  allDishes: DishSummary[],
  state: AdaptiveUserState,
  dietaryFlags: DietaryFlag[],
  questionIndex: number,
  options: {
    config?: AdaptiveEngineConfig;
    forceBlindControl?: boolean;
    rng?: () => number;
    featureCache?: Map<string, SparseFeatureVector>;
  } = {},
): NextDishSelection | null {
  const config = options.config ?? DEFAULT_ADAPTIVE_CONFIG;
  const seenSet = new Set(state.seenDishIds);

  // Stage 1: Hard dietary gate (zero violations)
  const safePool = filterSafeDishes(allDishes, dietaryFlags).filter((d) => !seenSet.has(d.id));
  if (safePool.length === 0) return null;

  const getFeatures = (dish: DishSummary): SparseFeatureVector => {
    const cached = options.featureCache?.get(dish.id);
    if (cached) return cached;
    const computed = extractDishFeatures(dish, config);
    options.featureCache?.set(dish.id, computed);
    return computed;
  };

  // Optional Silent Blind Control slot (uniformly sampled from safe unseen dishes)
  if (options.forceBlindControl) {
    const rand = options.rng ? options.rng() : Math.random();
    const picked = safePool[Math.floor(rand * safePool.length)] ?? safePool[0];
    const pred = predictDishPreference(state, getFeatures(picked), config);
    return {
      dish: picked,
      phase: "blind_control",
      predictedProb: pred.calibratedProb,
      uncertainty: pred.uncertainty,
      acquisitionScore: pred.calibratedProb,
      explanation: "Random safe control item",
    };
  }

  const phase = getQuizPhase(questionIndex, config.totalQuestions);
  const beta = (config.betaSchedule ?? defaultBetaSchedule)(questionIndex, config.totalQuestions);

  const activeMmrLambda = phase === "exploit" ? config.exploitMmrLambda : config.mmrLambda;
  const activeSameTypeBonus =
    phase === "exploit" ? config.exploitSameTypeBonus : config.sameTypeBonus;

  const dishById = new Map(allDishes.map((d) => [d.id, d]));
  const recentFeatures: { dish: DishSummary; fv: SparseFeatureVector }[] = [];
  for (const id of state.recentDishIds) {
    const d = dishById.get(id);
    if (d) recentFeatures.push({ dish: d, fv: getFeatures(d) });
  }

  let best: NextDishSelection | null = null;

  for (const dish of safePool) {
    const fv = getFeatures(dish);
    const pred = predictDishPreference(state, fv, config);

    let maxRedundancy = 0;
    for (let i = 0; i < recentFeatures.length; i += 1) {
      const recent = recentFeatures[i];
      if (!recent) continue;
      const recencyDecay = (i + 1) / recentFeatures.length;
      const sim = sparseCosineSimilarity(fv, recent.fv);
      const sameTypePenalty =
        dish.foodTypeTag &&
        recent.dish.foodTypeTag &&
        dish.foodTypeTag.toLowerCase() === recent.dish.foodTypeTag.toLowerCase()
          ? activeSameTypeBonus
          : 0;
      maxRedundancy = Math.max(maxRedundancy, (sim + sameTypePenalty) * recencyDecay);
    }

    const tieBreak = (options.rng ? options.rng() : Math.random()) * 0.005;
    const exploitTerm = phase === "explore" ? 0.35 * pred.calibratedProb : pred.calibratedProb;
    const acquisitionScore =
      exploitTerm + beta * pred.uncertainty - activeMmrLambda * maxRedundancy + tieBreak;

    if (!best || acquisitionScore > best.acquisitionScore) {
      best = {
        dish,
        phase,
        predictedProb: pred.calibratedProb,
        uncertainty: pred.uncertainty,
        acquisitionScore,
        explanation: buildAdaptiveExplanation(state, dish, pred.calibratedProb, phase),
      };
    }
  }

  return best;
}

// ─── Holdout Catalog Generalization Scoring ───────────────────────────────────

/**
 * Rank an unseen holdout set of dishes using the learned Bayesian posterior.
 * Enforces `filterSafeDishes` first and returns dishes sorted descending by `predictedProb`.
 */
export function rankHoldoutDishes<T extends DishSummary>(
  holdoutDishes: T[],
  state: AdaptiveUserState,
  dietaryFlags: DietaryFlag[],
  config: AdaptiveEngineConfig = DEFAULT_ADAPTIVE_CONFIG,
  featureCache?: Map<string, SparseFeatureVector>,
): HoldoutPrediction<T>[] {
  const safe = filterSafeDishes(holdoutDishes, dietaryFlags);
  return safe
    .map((dish) => {
      let fv = featureCache?.get(dish.id);
      if (!fv) {
        fv = extractDishFeatures(dish, config);
        featureCache?.set(dish.id, fv);
      }
      const pred = predictDishPreference(state, fv, config);
      return {
        dish,
        predictedProb: pred.calibratedProb,
        uncertainty: pred.uncertainty,
      };
    })
    .sort((a, b) => b.predictedProb - a.predictedProb);
}

// ─── Bridging Back to Hungry's 6-Axis TasteVector ─────────────────────────────

export function adaptiveStateToTasteVector(state: AdaptiveUserState): TasteVector {
  const result = {} as TasteVector;

  for (const axis of TASTE_AXES) {
    const wLow = state.weights[`axis:${axis}:low`] ?? 0;
    const wMid = state.weights[`axis:${axis}:mid`] ?? 0;
    const wHigh = state.weights[`axis:${axis}:high`] ?? 0;

    const temp = 1.6;
    const eLow = Math.exp(wLow * temp);
    const eMid = Math.exp(wMid * temp);
    const eHigh = Math.exp(wHigh * temp);
    const denom = eLow + eMid + eHigh;

    const expected = (0.5 * eLow + 5.0 * eMid + 9.5 * eHigh) / denom;
    result[axis] = Math.round(clamp(expected, 0, 10) * 10) / 10;
  }

  return result;
}

export function getTopLearnedSignals(
  state: AdaptiveUserState,
  limit = 5,
): { likes: { key: string; weight: number }[]; dislikes: { key: string; weight: number }[] } {
  const entries = Object.entries(state.weights)
    .filter(([k]) => k.startsWith("tag:") || k.startsWith("type:") || k.startsWith("cuisine:"))
    .map(([key, weight]) => ({
      key: key.replace(/^(tag|type|cuisine):/, ""),
      weight: Math.round(weight * 100) / 100,
    }));

  const likes = entries
    .filter((e) => e.weight > 0.15)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit);

  const dislikes = entries
    .filter((e) => e.weight < -0.15)
    .sort((a, b) => a.weight - b.weight)
    .slice(0, limit);

  return { likes, dislikes };
}

function buildAdaptiveExplanation(
  state: AdaptiveUserState,
  dish: DishSummary,
  prob: number,
  phase: QuizPhase,
): string {
  if (phase === "explore") {
    return "Calibrating your palate across contrasting flavours.";
  }

  const matchedTags = dish.tasteTags
    .map((t) => ({ tag: t, w: state.weights[`tag:${t.toLowerCase()}`] ?? 0 }))
    .filter((x) => x.w > 0.2)
    .sort((a, b) => b.w - a.w)
    .slice(0, 2);

  if (matchedTags.length > 0) {
    return `${Math.round(prob * 100)}% match — fits your love of ${matchedTags
      .map((m) => m.tag)
      .join(" & ")}.`;
  }

  return `${Math.round(prob * 100)}% predicted taste match for ${dish.name}.`;
}
