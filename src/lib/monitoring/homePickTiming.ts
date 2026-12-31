import type { View } from "react-native";

import { isAnalyticsEnabled } from "@/lib/analytics";
import { catalogNow, recordCatalogPaint } from "./catalogPerformance";

export type PickRead = { fromCache: boolean; readyAt: number };
export type HomePickTiming = ReturnType<typeof createHomePickTiming>;

type Viewport = (receive: (top: number, bottom: number) => void) => void;

export function halfVisible(y: number, height: number, top: number, bottom: number) {
  return height > 0 && Math.min(bottom, y + height) - Math.max(top, y) >= height / 2;
}

// One attempt per focused Home scope. Only aggregate milestone names and durations
// leave this object. A render, prefetch or a successful RPC alone is not a paint.
export function createHomePickTiming(viewport: Viewport) {
  const started = catalogNow();
  let active = isAnalyticsEnabled();
  let picked = false;
  let featured = false;
  let refresh: { start: number; slate: string; ack: boolean } | undefined;
  const heroes = new Set<View>();
  let generation = 0;

  function inspect() {
    if (!active || featured || !heroes.size) return;
    const request = ++generation;
    viewport((top, bottom) => {
      if (!active || featured || generation !== request || !(bottom > top)) return;
      for (const node of heroes) {
        node.measureInWindow?.((_, y, width, height) => {
          if (!active || featured || request !== generation || !heroes.has(node)) return;
          if (width > 0 && halfVisible(y, height, top, bottom)) {
            featured = true;
            heroes.clear();
            recordCatalogPaint("home", "featured_hero_visible", started, "success", "focus");
          }
        });
      }
    });
  }

  return {
    inspect,
    displayed(node: View) {
      if (active && !featured) {
        heroes.add(node);
        inspect();
      }
      return () => {
        heroes.delete(node);
      };
    },
    leadVisible(slate: string, read?: PickRead) {
      if (!active) return;
      if (read && !picked) {
        picked = true;
        const cached = read.fromCache || read.readyAt < started;
        recordCatalogPaint(
          "home",
          cached ? "top_picks_cached_visible" : "top_picks_fresh_visible",
          started,
          "success",
          "focus",
        );
      }
      if (refresh && refresh.slate !== slate && refresh.ack) {
        recordCatalogPaint("home", "top_picks_refresh_visible", refresh.start, "success", "tap");
        refresh = undefined;
      }
    },
    tapped(slate: string) {
      if (active) refresh = { start: catalogNow(), slate, ack: false };
    },
    acknowledged() {
      if (!active || !refresh || refresh.ack) return;
      refresh.ack = true;
      recordCatalogPaint("home", "top_picks_refresh_ack", refresh.start, "success", "tap");
    },
    cancel() {
      active = false;
      generation++;
      heroes.clear();
      refresh = undefined;
    },
  };
}
