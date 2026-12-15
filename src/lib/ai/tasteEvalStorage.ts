/**
 * Supabase persistence helper for the 50-question Taste Evaluation Lab.
 *
 * Calls the `submit_taste_eval_session` RPC atomically once the participant
 * completes the quiz and survey, so both signed-in Hungry users and anonymous
 * web testers can log results safely without permissive table-level UPDATE RLS.
 */

import type { DietaryFlag } from "@/types/domain";
import { getSupabaseClient } from "@/lib/services/supabase/client";
import {
  ENGINE_VERSION,
  type LoggedEvalEvent,
  type PalateRevealSummary,
} from "./tasteEvalSession";

export interface PersistTasteEvalPayload {
  participantLabel: string;
  dietaryFlags: DietaryFlag[];
  statedCravings: string[];
  events: LoggedEvalEvent[];
  summary: PalateRevealSummary;
  perceivedTailoringScore: number | null;
  offTargetDishIds: string[];
  engineVersion?: string;
}

export interface PersistTasteEvalResult {
  savedToRemote: boolean;
  sessionId: string | null;
  error?: string;
}

export async function persistTasteEvalSession(
  payload: PersistTasteEvalPayload,
): Promise<PersistTasteEvalResult> {
  const client = getSupabaseClient();
  if (!client) {
    return {
      savedToRemote: false,
      sessionId: null,
      error: "Supabase is not configured in this environment.",
    };
  }

  const formattedEvents = payload.events.map((e) => ({
    question_index: e.questionIndex,
    phase: e.phase,
    dish_id: e.dishId,
    dish_name: e.dishName,
    predicted_like_prob: Number(e.predictedLikeProb.toFixed(4)),
    uncertainty_score: Number(e.uncertaintyScore.toFixed(4)),
    action: e.action,
    latency_ms: Math.round(e.latencyMs),
  }));

  const { data, error } = await client.rpc("submit_taste_eval_session", {
    p_participant_label: payload.participantLabel.slice(0, 80) || "anonymous",
    p_engine_version: payload.engineVersion ?? ENGINE_VERSION,
    p_dietary_flags: payload.dietaryFlags,
    p_stated_cravings: payload.statedCravings.slice(0, 10),
    p_learned_taste_vector: payload.summary.learnedTasteVector,
    p_personalized_late_hit_rate: Number(payload.summary.personalizedLateHitRate.toFixed(4)),
    p_blind_control_hit_rate: Number(payload.summary.blindControlHitRate.toFixed(4)),
    p_perceived_tailoring_score: payload.perceivedTailoringScore,
    p_off_target_dish_ids: payload.offTargetDishIds.slice(0, 15),
    p_events: formattedEvents,
  });

  if (error) {
    return {
      savedToRemote: false,
      sessionId: null,
      error: error.message,
    };
  }

  return {
    savedToRemote: true,
    sessionId: typeof data === "string" ? data : null,
  };
}
