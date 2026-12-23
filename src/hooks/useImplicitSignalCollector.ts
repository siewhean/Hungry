/**
 * Implicit Signal Collector & Recommendation Funnel Telemetry
 *
 * Batches exposure, dwell, quick-bounce, high-intent conversion, and repeated-skip
 * signals without blocking UI. With `useUIStore.analyticsEnabled` off, nothing is collected or
 * sent, to PostHog or to our own service, and signals still waiting are dropped.
 */
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";

import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService, getServiceProvider } from "@/lib/services/serviceProvider";
import type {
  ImplicitSignalInput,
  RecommendationSurfaceName,
  RecommendationTelemetryEventType,
  TasteConfidenceTier,
} from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";

export const QUICK_BOUNCE_MS = 2_500;
export const DWELL_LIGHT_MS = 3_000;
export const DWELL_DEEP_MS = 8_000;
export const FLUSH_INTERVAL_MS = 15_000;
export const MAX_BATCH_SIZE = 20;
export const SKIP_DECAY_THRESHOLD = 3;
export const RANKING_VERSION = "v3-multi-interest";

export interface SlateContext {
  slateId: string;
  surface: RecommendationSurfaceName;
  dishId: string;
  position: number;
  tasteScore?: number;
  tasteConfidenceTier?: TasteConfidenceTier;
  rankingVersion?: string;
}

let signalBuffer: ImplicitSignalInput[] = [];
const emittedDedupeKeys = new Set<string>();
const topSlateSkipCounts = new Map<string, Set<string>>();
const openedDishIds = new Set<string>();
let lastOpenedSlateContext: SlateContext | null = null;

export function setLastOpenedSlateContext(ctx: SlateContext | null) {
  lastOpenedSlateContext = ctx;
  if (ctx?.dishId) {
    openedDishIds.add(ctx.dishId);
  }
}

export function getLastOpenedSlateContext(dishId?: string): SlateContext | null {
  if (!lastOpenedSlateContext) return null;
  if (dishId && lastOpenedSlateContext.dishId !== dishId) return null;
  return lastOpenedSlateContext;
}

export function classifyDwellMs(dwellMs: number): RecommendationTelemetryEventType {
  if (dwellMs < QUICK_BOUNCE_MS) return "quick_bounce";
  if (dwellMs >= DWELL_DEEP_MS) return "dwell_deep";
  return "dwell_light";
}

export function resolveConfidenceTier(confidence?: number): TasteConfidenceTier {
  if (typeof confidence === "number" && confidence >= 0.7) return "verified";
  if (typeof confidence === "number" && confidence > 0) return "baseline";
  return "untagged";
}

function purgeImplicitSignals(): void {
  signalBuffer = [];
  emittedDedupeKeys.clear();
  topSlateSkipCounts.clear();
}

// Opting out (Settings, the consent question, or the account's saved answer) drops what is waiting.
useUIStore.subscribe((state, previous) => {
  if (previous.analyticsEnabled && !state.analyticsEnabled) purgeImplicitSignals();
});

function dedupeKey(signal: ImplicitSignalInput): string {
  return `${signal.slateId ?? "none"}:${signal.dishId}:${signal.eventType ?? signal.type}`;
}

export function enqueueImplicitSignal(signal: ImplicitSignalInput): boolean {
  if (!useUIStore.getState().analyticsEnabled) {
    purgeImplicitSignals();
    return false;
  }
  const key = dedupeKey(signal);
  if (emittedDedupeKeys.has(key)) return false;
  emittedDedupeKeys.add(key);
  if (emittedDedupeKeys.size > 1000) {
    emittedDedupeKeys.clear();
  }
  signalBuffer.push(signal);
  if (signalBuffer.length >= MAX_BATCH_SIZE) {
    void flushImplicitSignals();
  }
  return true;
}

export async function flushImplicitSignals(): Promise<number> {
  if (!useUIStore.getState().analyticsEnabled) {
    purgeImplicitSignals();
    return 0;
  }
  if (signalBuffer.length === 0) return 0;
  const batch = signalBuffer.splice(0, 50);

  if (getServiceProvider().mode !== "supabase" || !useSessionStore.getState().isAuthenticated) {
    return batch.length;
  }

  try {
    await getHungryService().ai.processImplicitFeedback(batch);
  } catch (error) {
    // Telemetry is best-effort: report non-fatally and do not grow buffer unboundedly.
    reportError(error, { surface: "implicit_signal_collector", batchSize: batch.length });
  }
  return batch.length;
}

export function recordSlateImpressions(params: {
  slateId: string;
  surface: RecommendationSurfaceName;
  items: readonly {
    dishId: string;
    position: number;
    tasteScore?: number;
    tasteConfidence?: number;
  }[];
}) {
  const { slateId, surface, items } = params;
  if (!slateId || items.length === 0 || !useUIStore.getState().analyticsEnabled) return;
  const now = Date.now();
  const verifiedCount = items.filter(
    (i) => resolveConfidenceTier(i.tasteConfidence) === "verified",
  ).length;

  trackAnalyticsEvent("rec_slate_rendered", {
    slate_id: slateId,
    surface,
    ranking_version: RANKING_VERSION,
    item_count: items.length,
    verified_vector_pct: Math.round((verifiedCount / items.length) * 100),
  });

  for (const item of items) {
    const tier = resolveConfidenceTier(item.tasteConfidence);
    enqueueImplicitSignal({
      type: "category_click",
      dishId: item.dishId,
      timestamp: now,
      slateId,
      surface,
      rankingVersion: RANKING_VERSION,
      position: item.position,
      tasteScore: item.tasteScore,
      tasteConfidenceTier: tier,
      eventType: "impression",
    });

    // Repeated top-6 skip detection across 3 distinct slates without ever opening.
    if (item.position < 6 && !openedDishIds.has(item.dishId)) {
      let seenSlates = topSlateSkipCounts.get(item.dishId);
      if (!seenSlates) {
        seenSlates = new Set<string>();
        topSlateSkipCounts.set(item.dishId, seenSlates);
      }
      seenSlates.add(slateId);
      if (seenSlates.size >= SKIP_DECAY_THRESHOLD) {
        enqueueImplicitSignal({
          type: "rapid_scroll_past",
          dishId: item.dishId,
          timestamp: now,
          slateId,
          surface,
          rankingVersion: RANKING_VERSION,
          position: item.position,
          tasteConfidenceTier: tier,
          eventType: "repeated_skip_3x",
        });
      }
    }
  }
}

export function recordHighIntentAction(params: {
  dishId: string;
  action: "directions_tap" | "map_open" | "save" | "mark_tried" | "share" | "review_submitted";
  surface?: RecommendationSurfaceName;
}) {
  const ctx = getLastOpenedSlateContext(params.dishId);
  const now = Date.now();
  enqueueImplicitSignal({
    type: "dwell_time",
    dishId: params.dishId,
    timestamp: now,
    slateId: ctx?.slateId,
    surface: params.surface ?? ctx?.surface ?? "dish_detail",
    rankingVersion: ctx?.rankingVersion ?? RANKING_VERSION,
    position: ctx?.position,
    tasteScore: ctx?.tasteScore,
    tasteConfidenceTier: ctx?.tasteConfidenceTier,
    eventType: params.action,
  });

  if (useUIStore.getState().analyticsEnabled) {
    trackAnalyticsEvent("rec_high_intent_action", {
      action: params.action,
      surface: params.surface ?? ctx?.surface ?? "dish_detail",
      slate_id: ctx?.slateId,
      position: ctx?.position,
      ranking_version: ctx?.rankingVersion ?? RANKING_VERSION,
      taste_confidence_tier: ctx?.tasteConfidenceTier,
    });
  }
}

export function recordNegativeRecommendationSignal(params: {
  dishId: string;
  reason: "not_today" | "not_for_me";
  surface?: RecommendationSurfaceName;
  position?: number;
  slateId?: string;
}) {
  const now = Date.now();
  enqueueImplicitSignal({
    type: "ignored_recommendation",
    dishId: params.dishId,
    timestamp: now,
    slateId: params.slateId,
    surface: params.surface ?? "home",
    rankingVersion: RANKING_VERSION,
    position: params.position,
    eventType: params.reason,
  });

  if (useUIStore.getState().analyticsEnabled) {
    trackAnalyticsEvent("rec_negative_signal", {
      reason: params.reason,
      surface: params.surface ?? "home",
      slate_id: params.slateId,
      position: params.position,
      ranking_version: RANKING_VERSION,
    });
  }
}

export function _resetImplicitSignalCollectorForTest() {
  signalBuffer = [];
  emittedDedupeKeys.clear();
  topSlateSkipCounts.clear();
  openedDishIds.clear();
  lastOpenedSlateContext = null;
}

export function _getPendingImplicitSignalCountForTest(): number {
  return signalBuffer.length;
}

export function useImplicitSignalCollector() {
  const flushTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    flushTimerRef.current = setInterval(() => {
      void flushImplicitSignals();
    }, FLUSH_INTERVAL_MS);

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "background" || nextState === "inactive") {
        void flushImplicitSignals();
      }
    });

    return () => {
      if (flushTimerRef.current) clearInterval(flushTimerRef.current);
      subscription.remove();
      void flushImplicitSignals();
    };
  }, []);

  const trackDishView = useCallback((dishId: string, confidence?: number) => {
    const startTime = Date.now();
    const ctx = getLastOpenedSlateContext(dishId);
    const tier = ctx?.tasteConfidenceTier ?? resolveConfidenceTier(confidence);

    return () => {
      const dwellMs = Math.max(0, Date.now() - startTime);
      const eventType = classifyDwellMs(dwellMs);
      enqueueImplicitSignal({
        type: eventType === "quick_bounce" ? "rapid_scroll_past" : "dwell_time",
        dishId,
        timestamp: startTime,
        slateId: ctx?.slateId,
        surface: ctx?.surface ?? "dish_detail",
        rankingVersion: ctx?.rankingVersion ?? RANKING_VERSION,
        position: ctx?.position,
        dwellMs,
        tasteScore: ctx?.tasteScore,
        tasteConfidenceTier: tier,
        eventType,
      });

      if (useUIStore.getState().analyticsEnabled) {
        trackAnalyticsEvent("rec_dish_dwell", {
          slate_id: ctx?.slateId,
          surface: ctx?.surface ?? "dish_detail",
          position: ctx?.position,
          dwell_ms: dwellMs,
          outcome: eventType,
          taste_confidence_tier: tier,
          ranking_version: ctx?.rankingVersion ?? RANKING_VERSION,
        });
      }
    };
  }, []);

  const trackPhotoZoom = useCallback((dishId: string) => {
    const ctx = getLastOpenedSlateContext(dishId);
    enqueueImplicitSignal({
      type: "photo_zoom",
      dishId,
      timestamp: Date.now(),
      slateId: ctx?.slateId,
      surface: ctx?.surface ?? "dish_detail",
      rankingVersion: ctx?.rankingVersion ?? RANKING_VERSION,
      position: ctx?.position,
      tasteConfidenceTier: ctx?.tasteConfidenceTier,
      eventType: "photo_zoom",
    });
  }, []);

  const trackDishDismiss = useCallback((dishId: string) => {
    recordNegativeRecommendationSignal({ dishId, reason: "not_for_me", surface: "home" });
  }, []);

  const trackRapidScroll = useCallback((dishId: string) => {
    enqueueImplicitSignal({
      type: "rapid_scroll_past",
      dishId,
      timestamp: Date.now(),
      eventType: "repeated_skip_3x",
    });
  }, []);

  const trackCategoryClick = useCallback((dishId: string) => {
    enqueueImplicitSignal({
      type: "category_click",
      dishId,
      timestamp: Date.now(),
    });
  }, []);

  const flush = useCallback(() => flushImplicitSignals(), []);

  return {
    trackDishView,
    trackPhotoZoom,
    trackDishDismiss,
    trackRapidScroll,
    trackCategoryClick,
    flush,
  };
}
