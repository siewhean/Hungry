import assert from "node:assert/strict";
import test from "node:test";

import { developerToolsAvailable } from "@/app/screens/profile/developerToolsAvailability";
import { captureAccountOperation } from "@/features/auth/accountOperation";
import {
  clearDiscoverSnapshotCache,
  prefetchFeedDishImages,
} from "@/features/discover/discoverSnapshotCache";
import { getLiveEvalDeck, getLiveEvalDeckArtifact } from "@/lib/ai/liveEvalDeck";
import { ENGINE_VERSION, TasteEvalSessionController } from "@/lib/ai/tasteEvalSession";
import { persistTasteEvalSession } from "@/lib/ai/tasteEvalStorage";
import { readRepoFile } from "@/test/sourceContracts";
import {
  isVisitCheckInDue,
  useVisitCheckInStore,
  VISIT_CHECKIN_MAX_MS,
  VISIT_CHECKIN_MIN_MS,
} from "@/store/useVisitCheckInStore";

test("liveEvalDeck loads the generated evaluation deck with dishes", () => {
  const artifact = getLiveEvalDeckArtifact();
  const deck = getLiveEvalDeck();
  assert.ok(artifact.version >= 1);
  assert.ok(Array.isArray(deck) && deck.length > 0);
});

test("TasteEvalSessionController runs a bounded session and persistTasteEvalSession handles unconfigured Supabase", async () => {
  const controller = new TasteEvalSessionController({
    catalog: getLiveEvalDeck(),
    dietaryFlags: [],
    totalQuestions: 10,
  });
  const question = controller.getCurrentQuestion();
  assert.ok(question.selection);
  controller.submitAction("like");
  const summary = controller.buildPalateReveal();
  assert.ok(ENGINE_VERSION.length > 0);
  assert.ok(summary.learnedTasteVector);

  const result = await persistTasteEvalSession({
    participantLabel: "test-user",
    dietaryFlags: [],
    statedCravings: [],
    events: controller.getEvents(),
    summary,
    perceivedTailoringScore: 4,
    offTargetDishIds: [],
  });
  assert.equal(typeof result.savedToRemote, "boolean");
});

test("captureAccountOperation tracks session changes and developerToolsAvailable resolves cleanly", () => {
  const stillValid = captureAccountOperation();
  assert.equal(stillValid(), true);
  assert.equal(typeof developerToolsAvailable, "boolean");
});

test("discoverSnapshotCache clears cleanly and visit check-in respects 2h-24h window", async () => {
  await clearDiscoverSnapshotCache();
  prefetchFeedDishImages({ venues: [], results: [], isFallback: false });

  const now = 1_000_000_000;
  useVisitCheckInStore.getState().reset();
  useVisitCheckInStore.getState().recordDirectionsTap(
    {
      dishId: "d1",
      venueId: "v1",
      dishName: "Laksa",
      venueName: "328 Katong",
    },
    now,
  );
  const pending = useVisitCheckInStore.getState().pendingVisit;
  assert.equal(isVisitCheckInDue(pending, now + VISIT_CHECKIN_MIN_MS - 1), false);
  assert.equal(isVisitCheckInDue(pending, now + VISIT_CHECKIN_MIN_MS), true);
  assert.equal(isVisitCheckInDue(pending, now + VISIT_CHECKIN_MAX_MS + 1), false);
  useVisitCheckInStore.getState().completeVisitCheckIn();
  assert.equal(useVisitCheckInStore.getState().pendingVisit, null);
});

test("infra hooks and catalogInvalidationBus keep expected contracts", () => {
  assert.match(readRepoFile("src/hooks/useReduceTransparency.ts"), /isReduceTransparencyEnabled/);
  assert.match(
    readRepoFile("src/lib/images/usePrefetchAhead.ts"),
    /export function usePrefetchAhead/,
  );
  assert.match(
    readRepoFile("src/lib/services/supabase/catalogInvalidationBus.ts"),
    /publication_version_bump/,
  );
});
