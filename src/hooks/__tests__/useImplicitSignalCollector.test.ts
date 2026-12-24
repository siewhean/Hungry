import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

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
import {
  getServiceProvider,
  setMockServiceProvider,
  setServiceProvider,
} from "@/lib/services/serviceProvider";
import type { ImplicitSignalInput } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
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

describe("implicit signals and the analytics opt-out", () => {
  let sent: ImplicitSignalInput[][] = [];
  const signal = (dishId: string): ImplicitSignalInput => ({
    type: "category_click",
    dishId,
    slateId: "slate-1",
    eventType: "impression",
    timestamp: 1000,
  });

  beforeEach(() => {
    sent = [];
    const base = getServiceProvider();
    setServiceProvider({
      ...base,
      mode: "supabase",
      service: {
        ...base.service,
        ai: {
          ...base.service.ai,
          processImplicitFeedback: async (batch) => {
            sent.push(batch);
            return { sweet: 5, spicy: 5, sour: 5, salty: 5, rich: 5, aromatic: 5 };
          },
        },
      },
    });
    useSessionStore.setState({ isAuthenticated: true });
    useUIStore.getState().setAnalyticsEnabled(true);
    _resetImplicitSignalCollectorForTest();
  });

  afterEach(() => {
    _resetImplicitSignalCollectorForTest();
    useUIStore.getState().setAnalyticsEnabled(true);
    useSessionStore.setState({ isAuthenticated: false });
    setMockServiceProvider();
  });

  it("sends signals while analytics is on", async () => {
    enqueueImplicitSignal(signal("d1"));
    assert.equal(await flushImplicitSignals(), 1);
    assert.deepEqual(
      sent.map((batch) => batch.map((item) => item.dishId)),
      [["d1"]],
    );
  });

  it("drops waiting signals the moment the person opts out", async () => {
    enqueueImplicitSignal(signal("d1"));
    useUIStore.getState().setAnalyticsEnabled(false);
    assert.equal(_getPendingImplicitSignalCountForTest(), 0);

    useUIStore.getState().setAnalyticsEnabled(true);
    assert.equal(await flushImplicitSignals(), 0, "opting back in does not revive them");
    assert.deepEqual(sent, []);
  });

  it("collects and sends nothing while opted out", async () => {
    useUIStore.getState().setAnalyticsEnabled(false);
    assert.equal(enqueueImplicitSignal(signal("d1")), false);
    recordHighIntentAction({ dishId: "d1", action: "save" });
    // More than one full batch, which would otherwise flush by itself.
    recordSlateImpressions({
      slateId: "slate-2",
      surface: "home",
      items: Array.from({ length: 25 }, (_, position) => ({ dishId: `d${position}`, position })),
    });
    assert.equal(_getPendingImplicitSignalCountForTest(), 0);
    assert.equal(await flushImplicitSignals(), 0);
    assert.deepEqual(sent, []);
  });

  it("skips seen while opted out do not count towards a repeated skip later", () => {
    const show = (slateId: string) =>
      recordSlateImpressions({ slateId, surface: "home", items: [{ dishId: "d1", position: 0 }] });
    useUIStore.getState().setAnalyticsEnabled(false);
    show("slate-1");
    show("slate-2");
    useUIStore.getState().setAnalyticsEnabled(true);
    show("slate-3");
    assert.equal(_getPendingImplicitSignalCountForTest(), 1, "one impression, no repeated skip");
  });
});
