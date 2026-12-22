import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  _getPendingImplicitSignalCountForTest,
  _resetImplicitSignalCollectorForTest,
  classifyDwellMs,
  enqueueImplicitSignal,
  flushImplicitSignals,
  recordHighIntentAction,
  recordSlateImpressions,
  setLastOpenedSlateContext,
} from "../useImplicitSignalCollector";
import {
  clearTrackedAnalyticsEvents,
  getTrackedAnalyticsEvents,
  setAnalyticsEnabled,
} from "@/lib/analytics";
import { useUIStore } from "@/store/useUIStore";

describe("useImplicitSignalCollector", () => {
  beforeEach(() => {
    _resetImplicitSignalCollectorForTest();
    clearTrackedAnalyticsEvents();
    setAnalyticsEnabled(true);
    useUIStore.getState().setAnalyticsEnabled(true);
  });

  it("classifies quick bounce (<2.5s), light dwell, and deep dwell (>=8s)", () => {
    assert.equal(classifyDwellMs(1200), "quick_bounce");
    assert.equal(classifyDwellMs(4500), "dwell_light");
    assert.equal(classifyDwellMs(9500), "dwell_deep");
  });

  it("deduplicates identical (slateId, dishId, eventType) signals", () => {
    const first = enqueueImplicitSignal({
      type: "category_click",
      dishId: "d1",
      slateId: "s1",
      eventType: "impression",
      timestamp: 1000,
    });
    const dup = enqueueImplicitSignal({
      type: "category_click",
      dishId: "d1",
      slateId: "s1",
      eventType: "impression",
      timestamp: 1001,
    });
    assert.equal(first, true);
    assert.equal(dup, false);
    assert.equal(_getPendingImplicitSignalCountForTest(), 1);
  });

  it("detects repeated_skip_3x across 3 top-6 slates for unopened dishes", async () => {
    recordSlateImpressions({
      slateId: "slate-1",
      surface: "home",
      items: [{ dishId: "d-skip", position: 1, tasteConfidence: 0.9 }],
    });
    recordSlateImpressions({
      slateId: "slate-2",
      surface: "home",
      items: [{ dishId: "d-skip", position: 2, tasteConfidence: 0.9 }],
    });
    recordSlateImpressions({
      slateId: "slate-3",
      surface: "home",
      items: [{ dishId: "d-skip", position: 0, tasteConfidence: 0.9 }],
    });
    // 3 impressions + 1 repeated_skip_3x = 4 signals
    assert.equal(_getPendingImplicitSignalCountForTest(), 4);
    const flushed = await flushImplicitSignals();
    assert.equal(flushed, 4);
    assert.equal(_getPendingImplicitSignalCountForTest(), 0);
  });

  it("suppresses analytics events when analyticsEnabled is false and joins high-intent actions", () => {
    setLastOpenedSlateContext({
      slateId: "slate-home-9",
      surface: "home",
      dishId: "d-99",
      position: 2,
      tasteConfidenceTier: "verified",
    });

    useUIStore.getState().setAnalyticsEnabled(false);
    setAnalyticsEnabled(false);
    recordHighIntentAction({ dishId: "d-99", action: "directions_tap" });
    assert.equal(getTrackedAnalyticsEvents().length, 0);

    useUIStore.getState().setAnalyticsEnabled(true);
    setAnalyticsEnabled(true);
    recordHighIntentAction({ dishId: "d-99", action: "save" });
    const events = getTrackedAnalyticsEvents();
    assert.equal(events.length, 1);
    assert.equal(events[0].event, "rec_high_intent_action");
    assert.equal(events[0].properties.slate_id, "slate-home-9");
    assert.equal(events[0].properties.position, 2);
  });
});
