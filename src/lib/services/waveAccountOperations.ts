import { getSupabaseClient } from "./supabase/client";
import { READ_TIMEOUT_MS, withNetworkTimeout } from "./networkPolicy";

export const isDishIntentTransportAvailable = () => getSupabaseClient() !== null;

export async function recordOnboardingFeedbackBatch(input: {
  user_id: string;
  batch_id?: string;
  usual_areas?: string[];
  meal_times?: object;
  liked?: string[];
  passed?: string[];
}) {
  const client = getSupabaseClient();
  if (!client) throw new Error("The account service is unavailable.");
  const { data, error } = await client.rpc("record_onboarding_dish_feedback", { p_input: input });
  if (error) throw error;
  return data;
}

export async function applyDishIntent(input: {
  p_operation_id: string;
  p_owner_id: string;
  p_kind: "save" | "tried";
  p_dish_id: string;
  p_desired: boolean;
  p_client_occurred_at: string;
}) {
  const client = getSupabaseClient();
  if (!client) throw new Error("The account service is unavailable.");
  const { data, error } = await withNetworkTimeout(
    (signal) => client.rpc("apply_dish_intent", input).abortSignal(signal),
    READ_TIMEOUT_MS,
  );
  if (error) throw error;
  return data;
}
