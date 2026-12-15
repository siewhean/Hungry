/**
 * Real-Life Adaptive Taste Evaluation Session Controller (v2.2)
 *
 * Drives both 30-question (recommended ~90s human pilot) and 50-question deep
 * swipe quizzes across mobile & Expo Web, injects 3 silent blind control dishes
 * in the late exploitation window, tracks swipe latency, and builds the Palate Reveal.
 */

import type { DietaryFlag, DishSummary, TasteVector } from "@/types/domain";
import {
  adaptiveStateToTasteVector,
  createInitialAdaptiveState,
  DEFAULT_ADAPTIVE_CONFIG,
  getTopLearnedSignals,
  selectNextAdaptiveDish,
  updateAdaptiveState,
  type AdaptiveEngineConfig,
  type AdaptiveUserState,
  type NextDishSelection,
  type QuizPhase,
  type SparseFeatureVector,
  type SwipeAction,
} from "./adaptiveTasteEngine";

export const ENGINE_VERSION = "v2.2-bayesian-ucb-mmr";
export const DEFAULT_30Q_BLIND_CONTROL_SLOTS = [23, 26, 29] as const;
export const DEFAULT_BLIND_CONTROL_SLOTS = [39, 44, 48] as const;

export function getDefaultBlindControlSlots(totalQuestions: number): readonly number[] {
  if (totalQuestions === 30) return DEFAULT_30Q_BLIND_CONTROL_SLOTS;
  if (totalQuestions === 50) return DEFAULT_BLIND_CONTROL_SLOTS;
  if (totalQuestions < 10) return [];
  const s1 = Math.max(1, Math.round(totalQuestions * 0.76));
  const s2 = Math.max(s1 + 1, Math.round(totalQuestions * 0.86));
  const s3 = Math.min(totalQuestions, Math.max(s2 + 1, Math.round(totalQuestions * 0.96)));
  return [s1, s2, s3];
}

export interface LoggedEvalEvent {
  questionIndex: number;
  phase: QuizPhase;
  dishId: string;
  dishName: string;
  predictedLikeProb: number;
  uncertaintyScore: number;
  action: SwipeAction;
  latencyMs: number;
}

export interface ConvergenceBlock {
  label: string;
  hitRate: number; // 0..1
  likes: number;
  total: number;
}

export interface PalateRevealSummary {
  learnedTasteVector: TasteVector;
  personaTitle: string;
  blocks: ConvergenceBlock[];
  personalizedLateHitRate: number;
  blindControlHitRate: number;
  personalizationLift: number;
  topLikes: { key: string; weight: number }[];
  topDislikes: { key: string; weight: number }[];
  lateDishes: { dish: DishSummary; action: SwipeAction; isControl: boolean }[];
}

export class TasteEvalSessionController {
  private readonly catalog: DishSummary[];
  private readonly dishById: Map<string, DishSummary>;
  private readonly featureCache = new Map<string, SparseFeatureVector>();
  private readonly dietaryFlags: DietaryFlag[];
  private readonly blindControlSlots: Set<number>;
  private readonly config: AdaptiveEngineConfig;

  private state: AdaptiveUserState;
  private currentQuestionIndex = 1;
  private currentSelection: NextDishSelection | null = null;
  private questionShownAtMs = Date.now();
  private events: LoggedEvalEvent[] = [];

  constructor(params: {
    catalog: DishSummary[];
    dietaryFlags: DietaryFlag[];
    seedVector?: TasteVector;
    totalQuestions?: number;
    blindControlSlots?: readonly number[];
    config?: Partial<AdaptiveEngineConfig>;
    rng?: () => number;
  }) {
    const totalQuestions = params.totalQuestions ?? 30;
    this.catalog = params.catalog;
    this.dishById = new Map(params.catalog.map((d) => [d.id, d]));
    this.dietaryFlags = params.dietaryFlags;
    this.config = {
      ...DEFAULT_ADAPTIVE_CONFIG,
      ...params.config,
      totalQuestions,
    };
    this.blindControlSlots = new Set(
      params.blindControlSlots ?? getDefaultBlindControlSlots(totalQuestions),
    );
    this.state = createInitialAdaptiveState(params.seedVector, this.config);
    this.prepareNextDish(params.rng);
  }

  private prepareNextDish(rng?: () => number) {
    if (this.currentQuestionIndex > this.config.totalQuestions) {
      this.currentSelection = null;
      return;
    }

    this.currentSelection = selectNextAdaptiveDish(
      this.catalog,
      this.state,
      this.dietaryFlags,
      this.currentQuestionIndex,
      {
        config: this.config,
        forceBlindControl: this.blindControlSlots.has(this.currentQuestionIndex),
        featureCache: this.featureCache,
        rng,
      },
    );
    this.questionShownAtMs = Date.now();
  }

  public getCurrentQuestion(): {
    questionIndex: number;
    totalQuestions: number;
    selection: NextDishSelection | null;
    isComplete: boolean;
  } {
    return {
      questionIndex: this.currentQuestionIndex,
      totalQuestions: this.config.totalQuestions,
      selection: this.currentSelection,
      isComplete:
        this.currentQuestionIndex > this.config.totalQuestions || this.currentSelection === null,
    };
  }

  public submitAction(action: SwipeAction, rng?: () => number): LoggedEvalEvent | null {
    if (!this.currentSelection) return null;

    const latencyMs = Math.max(0, Date.now() - this.questionShownAtMs);
    const { dish, phase, predictedProb, uncertainty } = this.currentSelection;

    this.state = updateAdaptiveState(
      this.state,
      dish,
      action,
      { questionIndex: this.currentQuestionIndex, phase, latencyMs },
      this.config,
    );

    const event: LoggedEvalEvent = {
      questionIndex: this.currentQuestionIndex,
      phase,
      dishId: dish.id,
      dishName: dish.name,
      predictedLikeProb: predictedProb,
      uncertaintyScore: uncertainty,
      action,
      latencyMs,
    };
    this.events.push(event);

    this.currentQuestionIndex += 1;
    this.prepareNextDish(rng);
    return event;
  }

  public getEvents(): LoggedEvalEvent[] {
    return [...this.events];
  }

  public getAdaptiveState(): AdaptiveUserState {
    return this.state;
  }

  public buildPalateReveal(): PalateRevealSummary {
    const learnedTasteVector = adaptiveStateToTasteVector(this.state);
    const { likes: topLikes, dislikes: topDislikes } = getTopLearnedSignals(this.state, 5);

    const numBlocks = 5;
    const blockSize = Math.max(1, Math.floor(this.config.totalQuestions / numBlocks));
    const blocks: ConvergenceBlock[] = [];

    for (let b = 0; b < numBlocks; b += 1) {
      const start = b * blockSize + 1;
      const end = b === numBlocks - 1 ? this.config.totalQuestions : (b + 1) * blockSize;
      const relevant = this.events.filter(
        (e) =>
          e.questionIndex >= start &&
          e.questionIndex <= end &&
          e.phase !== "blind_control" &&
          e.action !== "skip",
      );
      const likeCount = relevant.filter((e) => e.action === "like" || e.action === "love").length;
      blocks.push({
        label: `Q${start}–${end}`,
        likes: likeCount,
        total: relevant.length,
        hitRate: relevant.length > 0 ? likeCount / relevant.length : 0,
      });
    }

    const lateWindow = Math.max(6, Math.round(this.config.totalQuestions * 0.3));
    const lateCutoff = Math.max(1, this.config.totalQuestions - lateWindow);
    const latePersonalized = this.events.filter(
      (e) =>
        e.questionIndex > lateCutoff &&
        e.phase !== "blind_control" &&
        e.action !== "skip",
    );
    const lateLikes = latePersonalized.filter(
      (e) => e.action === "like" || e.action === "love",
    ).length;
    const personalizedLateHitRate =
      latePersonalized.length > 0 ? lateLikes / latePersonalized.length : 0;

    const blindControls = this.events.filter(
      (e) => e.phase === "blind_control" && e.action !== "skip",
    );
    const controlLikes = blindControls.filter(
      (e) => e.action === "like" || e.action === "love",
    ).length;
    const blindControlHitRate = blindControls.length > 0 ? controlLikes / blindControls.length : 0;

    const finalReviewWindow = Math.min(10, Math.max(6, Math.round(this.config.totalQuestions * 0.25)));
    const finalCutoff = Math.max(0, this.config.totalQuestions - finalReviewWindow);
    const lateDishes = this.events
      .filter((e) => e.questionIndex > finalCutoff)
      .map((e) => ({
        dish: this.dishById.get(e.dishId)!,
        action: e.action,
        isControl: e.phase === "blind_control",
      }))
      .filter((x) => Boolean(x.dish));

    return {
      learnedTasteVector,
      personaTitle: inferPersonaTitle(learnedTasteVector),
      blocks,
      personalizedLateHitRate,
      blindControlHitRate,
      personalizationLift: personalizedLateHitRate - blindControlHitRate,
      topLikes,
      topDislikes,
      lateDishes,
    };
  }
}

function inferPersonaTitle(v: TasteVector): string {
  if (v.spicy >= 7.5) return "The Shiok Spice Seeker";
  if (v.rich >= 7.5 && v.aromatic >= 7) return "The Wok-Hei Connoisseur";
  if (v.sweet >= 7) return "The Sweet Treat Explorer";
  if (v.rich <= 4 && v.spicy <= 3.5) return "The Clean Broth Purist";
  if (v.sour >= 6.5) return "The Tangy Zest Hunter";
  return "The Balanced SG Foodie";
}
