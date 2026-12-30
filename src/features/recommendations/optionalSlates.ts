/**
 * The taste rails on Home, Search, dish and stall pages are extras: they stay hidden when their
 * read fails. When the server cancels that read as too slow (57014) it has already worked on it
 * for the full statement timeout, on the same database every other screen is waiting for. So
 * after one such timeout the rails stop asking for a while. Other errors do not pause them, and
 * onboarding, which has its own Retry, does not go through here.
 */
import type { RecommendationSlate, RecommendationSlateRequest } from "@/lib/services/types";

export const OPTIONAL_SLATE_PAUSE_MS = 10 * 60_000;

type SlateSource = { getSlate(request: RecommendationSlateRequest): Promise<RecommendationSlate> };

let pausedUntil = 0;

export function resetOptionalSlatePause(): void {
  pausedUntil = 0;
}

export function optionalSlates(service: SlateSource, now: () => number = Date.now): SlateSource {
  return {
    async getSlate(request) {
      if (now() < pausedUntil) {
        return { surface: request.surface, generatedAt: new Date(now()).toISOString(), items: [] };
      }
      try {
        return await service.getSlate(request);
      } catch (error) {
        if ((error as { code?: unknown } | null)?.code === "57014") {
          pausedUntil = now() + OPTIONAL_SLATE_PAUSE_MS;
        }
        throw error;
      }
    },
  };
}
