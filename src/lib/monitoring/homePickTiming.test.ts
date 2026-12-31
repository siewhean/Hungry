import assert from "node:assert/strict";
import test, { beforeEach, afterEach } from "node:test";
import type { View } from "react-native";
import {
  clearTrackedAnalyticsEvents,
  getTrackedAnalyticsEvents,
  setAnalyticsEnabled,
} from "@/lib/analytics";
import { createHomePickTiming, halfVisible } from "./homePickTiming";

beforeEach(() => {
  setAnalyticsEnabled(true);
  clearTrackedAnalyticsEvents();
});
afterEach(() => {
  setAnalyticsEnabled(true);
  clearTrackedAnalyticsEvents();
});
const events = () =>
  getTrackedAnalyticsEvents().map(({ properties }) => [
    properties.milestone,
    properties.timing_origin,
    properties.duration_ms,
  ]);
const viewport = (measure: (top: number, bottom: number) => void) => measure(10, 110);

test("first measured recommendation and refresh busy/changed paint record once, without slate IDs", (t) => {
  const now = t.mock.method(Date, "now", () => 1000);
  const monitor = createHomePickTiming(viewport);
  now.mock.mockImplementation(() => 1210);
  monitor.leadVisible("private-old", { fromCache: false, readyAt: 1200 });
  monitor.leadVisible("private-old", { fromCache: false, readyAt: 1200 });
  monitor.tapped("private-old");
  now.mock.mockImplementation(() => 1220);
  monitor.acknowledged();
  monitor.acknowledged();
  monitor.leadVisible("private-old");
  now.mock.mockImplementation(() => 1300);
  monitor.leadVisible("private-new");
  monitor.leadVisible("private-new");
  assert.deepEqual(events(), [
    ["top_picks_fresh_visible", "focus", 210],
    ["top_picks_refresh_ack", "tap", 10],
    ["top_picks_refresh_visible", "tap", 90],
  ]);
  assert.doesNotMatch(JSON.stringify(getTrackedAnalyticsEvents()), /private-/);
});
test("unverified fallback never passes for a cache hit; retained and cached reads do", (t) => {
  t.mock.method(Date, "now", () => 1000);
  const monitor = createHomePickTiming(viewport);
  monitor.leadVisible("fallback");
  assert.deepEqual(events(), []);
  monitor.leadVisible("cached", { fromCache: true, readyAt: 1000 });
  createHomePickTiming(viewport).leadVisible("revisit", { fromCache: false, readyAt: 990 });
  assert.deepEqual(
    events().map(([name]) => name),
    ["top_picks_cached_visible", "top_picks_cached_visible"],
  );
});
test("hero requires image display and viewport overlap, ignores stale native callbacks and blur", () => {
  assert.equal(halfVisible(81, 60, 10, 110), false);
  assert.equal(halfVisible(80, 60, 10, 110), true);
  let y = 81;
  const node = {
    measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, y, 80, 60),
  } as View;
  const monitor = createHomePickTiming(viewport);
  monitor.inspect();
  const remove = monitor.displayed(node);
  remove();
  y = 70;
  monitor.inspect();
  assert.deepEqual(events(), []);
  monitor.displayed(node);
  monitor.inspect();
  assert.deepEqual(
    events().map(([name]) => name),
    ["featured_hero_visible"],
  );
  let deferred: (() => void) | undefined;
  const stale = createHomePickTiming((cb) => {
    deferred = () => viewport(cb);
  });
  stale.displayed(node);
  stale.cancel();
  deferred?.();
  assert.equal(events().length, 1);
});
test("Home timings respect opt out both at entry and before first paint", () => {
  const current = createHomePickTiming(viewport);
  setAnalyticsEnabled(false);
  current.leadVisible("ignore", { fromCache: true, readyAt: 0 });
  const monitor = createHomePickTiming(viewport);
  setAnalyticsEnabled(true);
  monitor.tapped("ignore");
  monitor.acknowledged();
  monitor.leadVisible("ignore", { fromCache: true, readyAt: 0 });
  assert.deepEqual(events(), []);
});
