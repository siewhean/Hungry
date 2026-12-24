import assert from "node:assert/strict";
import test from "node:test";

import { useUIStore } from "@/store/useUIStore";
import {
  _getPendingImplicitSignalCountForTest,
  _resetImplicitSignalCollectorForTest,
  classifyDwellMs,
  DWELL_DEEP_MS,
  DWELL_LIGHT_MS,
  enqueueImplicitSignal,
  flushImplicitSignals,
  getLastOpenedSlateContext,
  QUICK_BOUNCE_MS,
  recordHighIntentAction,
  recordNegativeRecommendationSignal,
  recordSlateImpressions,
  resolveConfidenceTier,
  setLastOpenedSlateContext,
} from "./useImplicitSignalCollector";

test("useImplicitSignalCollector classifies dwell times, confidence tiers, and slate context", () => {
  assert.equal(classifyDwellMs(QUICK_BOUNCE_MS - 1), "quick_bounce");
  assert.equal(classifyDwellMs(DWELL_LIGHT_MS), "dwell_light");
  assert.equal(classifyDwellMs(DWELL_DEEP_MS), "dwell_deep");

  assert.equal(resolveConfidenceTier(0.85), "verified");
  assert.equal(resolveConfidenceTier(0.3), "baseline");
  assert.equal(resolveConfidenceTier(0), "untagged");
  assert.equal(resolveConfidenceTier(undefined), "untagged");

  setLastOpenedSlateContext({
    slateId: "slate-1",
    surface: "home",
    dishId: "dish-1",
    position: 0,
    tasteScore: 88,
    tasteConfidenceTier: "verified",
  });
  assert.equal(getLastOpenedSlateContext("dish-1")?.slateId, "slate-1");
  assert.equal(getLastOpenedSlateContext("dish-other"), null);
  setLastOpenedSlateContext(null);
  assert.equal(getLastOpenedSlateContext(), null);
});

test("enqueueImplicitSignal respects analyticsEnabled and deduplicates identical signals", () => {
  useUIStore.setState({ analyticsEnabled: true });
  const first = enqueueImplicitSignal({
    dishId: "dish-implicit-1",
    slateId: "slate-implicit-1",
    surface: "home",
    eventType: "dwell_light",
    type: "dwell_time",
    timestamp: 1_000_000,
  });
  const duplicate = enqueueImplicitSignal({
    dishId: "dish-implicit-1",
    slateId: "slate-implicit-1",
    surface: "home",
    eventType: "dwell_light",
    type: "dwell_time",
    timestamp: 1_000_000,
  });
  assert.equal(first, true);
  assert.equal(duplicate, false);

  useUIStore.setState({ analyticsEnabled: false });
  const optedOut = enqueueImplicitSignal({
    dishId: "dish-implicit-2",
    slateId: "slate-implicit-2",
    surface: "home",
    eventType: "dwell_light",
    type: "dwell_time",
    timestamp: 1_000_000,
  });
  assert.equal(optedOut, false);
});

test("recordSlateImpressions, recordHighIntentAction, and flushImplicitSignals batch telemetry", async () => {
  useUIStore.setState({ analyticsEnabled: true });
  setLastOpenedSlateContext({
    slateId: "slate-hi-1",
    surface: "home",
    dishId: "dish-hi-1",
    position: 1,
    tasteScore: 91,
    tasteConfidenceTier: "verified",
  });

  for (const slateId of ["slate-s1", "slate-s2", "slate-s3"]) {
    recordSlateImpressions({
      slateId,
      surface: "home",
      items: [{ dishId: "dish-skipped-top", position: 0, tasteScore: 70, tasteConfidence: 0.8 }],
    });
  }

  recordHighIntentAction({ dishId: "dish-hi-1", action: "directions_tap" });
  recordNegativeRecommendationSignal({
    dishId: "dish-neg-1",
    reason: "not_today",
    surface: "home",
    position: 2,
    slateId: "slate-neg-1",
  });
  assert.ok(_getPendingImplicitSignalCountForTest() > 0);
  const flushed = await flushImplicitSignals();
  assert.ok(flushed > 0);
  _resetImplicitSignalCollectorForTest();
  assert.equal(_getPendingImplicitSignalCountForTest(), 0);
});
