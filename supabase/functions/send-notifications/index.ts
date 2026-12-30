// @ts-nocheck
/* eslint-disable import/no-unresolved */
import { reportFunctionError, serveWithSentry } from "../_shared/sentry.ts";
import { databaseApiUrl } from "../_shared/databaseUrl.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.52.0";
import { timingSafeEqual } from "../_shared/timingSafeEqual.ts";
import { TIMEOUT_MS } from "../_shared/timeouts.ts";

// Drains public.notification_jobs (filled by the dishes trigger, the weekly
// picks, meal-time and like-digest crons, the follow-request trigger and the merchant
// low-rating reviews trigger) and sends Expo
// pushes. Each job is rechecked before sending: the user (or, for low-rating
// alerts, the merchant account) still opted in, the dish (if any) still exists
// and is not sold out, the review (if any) is not hidden by moderation, outside
// the user's quiet hours (Singapore time; consumer pushes only), under their
// weekly cap (consumer pushes only), and not older than 48 hours (two hours
// for meal-time suggestions, which are also skipped when the user opened the
// app in the last three hours). Low-rating
// alerts open Merchant Centre, so they are only sent when the
// MERCHANT_ALERTS_ENABLED secret is "true" (set it when Merchant Centre ships).

type JsonObject = Record<string, unknown>;

// Matches the column defaults in notification_preferences; used when a user
// has a push token but never saved preferences (everything is off until turned on, except
// follow requests).
const DEFAULT_PREFERENCES = {
  push_enabled: false,
  stall_updates: false,
  weekly_picks: false,
  mealtime_suggestions: false,
  // Likes, follows and follow requests: on by default, one switch.
  social_activity: true,
  quiet_start_hour: 22,
  quiet_end_hour: 8,
  weekly_cap: 3,
};

const MAX_BATCH_SIZE = 500;
const MAX_ATTEMPTS = 3;
const STALE_AFTER_MS = 48 * 60 * 60 * 1000;
// A lunch nudge at 3pm is noise: meal-time jobs expire after two hours.
const MEALTIME_STALE_AFTER_MS = 2 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
// Android channels, one per kind of push, so a person can mute one kind in system settings
// without muting the rest. The app creates the same channels (src/lib/notifications/push.ts).
const ANDROID_CHANNEL_ID = "stall-updates";
const ANDROID_CHANNELS: Record<string, string> = {
  mealtime: "meal-picks",
  mealtime_paused: "meal-picks",
  weekly_picks: "weekly-picks",
  social_follow_request: "social",
  social_like_digest: "social",
  social_new_dishes_digest: "social",
  social_top_picks: "social",
};
const MERCHANT_LOW_RATING = "merchant_low_rating";
const MEALTIME = "mealtime";
// The one-off "we'll pause meal picks" push. It needs only the master switch, since meal picks
// were just turned off, and it never counts toward the weekly cap.
const MEALTIME_PAUSED = "mealtime_paused";
// A meal pick is skipped when the person opened Hungry this recently: they are already deciding.
const RECENTLY_ACTIVE_MS = 3 * 60 * 60 * 1000;
// A follow request is something a person is waiting on, so it never counts toward the
// weekly cap and is never held back by it. Like digests (one a day) do count.
const SOCIAL_FOLLOW_REQUEST = "social_follow_request";

function toJson(status: number, body: JsonObject): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function getBearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

function parseLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(MAX_BATCH_SIZE, Math.max(1, Math.floor(parsed)));
}

function singaporeHour(now: Date): number {
  return (now.getUTCHours() + 8) % 24;
}

function singaporeDate(now: Date): string {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isQuietHour(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start > end ? hour >= start || hour < end : hour >= start && hour < end;
}

function isSoldOut(flags: unknown): boolean {
  return (Array.isArray(flags) ? flags : []).some(
    (flag) =>
      String(flag)
        .toLowerCase()
        .replace(/[\s-]+/g, "_") === "sold_out",
  );
}

// Expo receipt acceptance is not a device-delivery guarantee. Keep polling private
// tickets independently of the send queue using the same authenticated worker.
class NotificationPersistenceError extends Error {}
class NotificationReceiptProviderError extends Error {}

function checked(result, operation) {
  if (result.error)
    throw new NotificationPersistenceError(
      `${operation}: ${result.error.message ?? "database_error"}`,
    );
  return result.data;
}

async function pollNotificationReceipts(client, expoAccessToken) {
  const rows =
    checked(await client.rpc("claim_notification_receipts", { p_limit: 1000 }), "claim_receipts") ??
    [];
  if (!rows.length) return 0;
  let body;
  try {
    const response = await fetch("https://exp.host/--/api/v2/push/getReceipts", {
      signal: AbortSignal.timeout(TIMEOUT_MS.push),
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(expoAccessToken ? { Authorization: `Bearer ${expoAccessToken}` } : {}),
      },
      body: JSON.stringify({ ids: rows.map((row) => row.ticket_id) }),
    });
    if (!response.ok) throw new Error("receipt_provider_rejected");
    body = await response.json();
  } catch (error) {
    throw new NotificationReceiptProviderError(
      `receipt_provider_failed: ${error?.message ?? error}`,
    );
  }
  const results = rows.map((row) => {
    const receipt = body?.data?.[row.ticket_id];
    return {
      ticket_id: row.ticket_id,
      status: receipt?.status === "ok" ? "ok" : receipt?.status === "error" ? "error" : "pending",
      error_code: receipt?.details?.error ?? null,
    };
  });
  checked(
    await client.rpc("settle_notification_receipts", { p_results: results }),
    "settle_receipts",
  );
  return results.filter((receipt) => receipt.status === "ok").length;
}

async function deliverFeedback(client) {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM")?.trim();
  const to = Deno.env.get("FEEDBACK_INBOX_TO")?.trim() || Deno.env.get("REPORT_DIGEST_TO")?.trim();
  if (!apiKey || !from || !to) return 0;
  const rows = checked(await client.rpc("claim_user_feedback", { p_limit: 10 }), "claim_feedback");
  let accepted = 0;
  await Promise.all(
    (rows ?? []).map(async (row) => {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          signal: AbortSignal.timeout(TIMEOUT_MS.email),
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": `hungry-feedback/${row.user_id}/${row.request_id}`,
          },
          body: JSON.stringify({
            from,
            to: [to],
            subject: `Hungry feedback · ${row.category}`,
            text: row.message,
          }),
        });
        if (!response.ok) throw new Error(`feedback_provider_${response.status}`);
        checked(
          // n-plus-one-ok: per-row finalization after external Resend API call
          await client
            .from("user_feedback")
            .update({ delivered_at: new Date().toISOString() })
            .eq("user_id", row.user_id)
            .eq("request_id", row.request_id),
          "finalize_feedback",
        );
        accepted += 1;
      } catch (error) {
        await reportFunctionError("send-notifications", error, { stage: "feedback_delivery" });
      }
    }),
  );
  return accepted;
}

serveWithSentry("send-notifications", async (request) => {
  if (request.method !== "POST") {
    return toJson(405, { error: "method_not_allowed" });
  }

  const workerToken = Deno.env.get("NOTIFICATION_WORKER_TOKEN") ?? "";
  if (!workerToken || !timingSafeEqual(getBearerToken(request), workerToken)) {
    return toJson(401, { error: "unauthorized" });
  }

  const supabaseUrl = databaseApiUrl();
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return toJson(500, { error: "missing_supabase_env" });
  }
  const expoAccessToken = Deno.env.get("EXPO_ACCESS_TOKEN") ?? "";
  const merchantAlertsEnabled = Deno.env.get("MERCHANT_ALERTS_ENABLED") === "true";

  const payload = (await request.json().catch(() => ({}))) as JsonObject;
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let delivered = 0;
  try {
    delivered = await pollNotificationReceipts(client, expoAccessToken);
  } catch (error) {
    // A provider outage leaves the claim lease retryable; it must not stop fresh sends.
    // Database failures remain fatal because receipt state cannot be trusted.
    if (!(error instanceof NotificationReceiptProviderError)) throw error;
    await reportFunctionError("send-notifications", error, { phase: "receipt_poll" });
  }

  let feedbackAccepted = 0;
  try {
    feedbackAccepted = await deliverFeedback(client);
  } catch (error) {
    await reportFunctionError("send-notifications", error, { stage: "feedback_claim" });
  }

  const { data: jobs, error: claimError } = await client.rpc("claim_notification_jobs", {
    p_limit: parseLimit(payload.limit),
  });
  if (claimError) {
    await reportFunctionError("send-notifications", claimError, { stage: "claim_jobs" });
    return toJson(500, { error: "claim_failed" });
  }
  if (!jobs?.length) {
    return toJson(200, { claimed: 0, delivered, feedbackAccepted });
  }

  const writeJobs = async (jobIds: string[], fields: JsonObject, expectedStatus?: string) => {
    let query = client
      .from("notification_jobs")
      .update({ locked_at: null, ...fields })
      .in("id", jobIds);
    if (expectedStatus) query = query.eq("status", expectedStatus);
    // All rows returned by one claim share its transaction timestamp. A worker
    // whose lease was reclaimed must not dispatch or finalize the new owner's job.
    if (expectedStatus) query = query.eq("locked_at", jobs[0].locked_at);
    const rows = checked(await query.select("id"), "finalize_jobs");
    if (!Array.isArray(rows) || rows.length !== jobIds.length)
      throw new Error("finalize_jobs: affected_row_mismatch");
  };
  const now = new Date();
  const userIds = [...new Set(jobs.map((job) => job.user_id))];
  const merchantJobs = jobs.filter((job) => job.category === MERCHANT_LOW_RATING);
  const dishIds = [
    ...new Set(
      jobs
        .filter((job) => job.category !== MERCHANT_LOW_RATING)
        .map((job) => job.dish_id)
        .filter(Boolean),
    ),
  ];
  const reviewIds = [...new Set(merchantJobs.map((job) => job.review_id).filter(Boolean))];
  const merchantAccountIds = [
    ...new Set(merchantJobs.map((job) => job.merchant_account_id).filter(Boolean)),
  ];

  const lookupResults = await Promise.all([
    client.from("notification_preferences").select("*").in("user_id", userIds),
    client.from("user_push_tokens").select("token, user_id, updated_at").in("user_id", userIds),
    client.from("dishes").select("id, availability_flags").in("id", dishIds),
    client
      .from("notification_jobs")
      .select("user_id")
      .in("status", ["sent", "accepted", "delivery_unknown"])
      .not("category", "in", `(${MERCHANT_LOW_RATING},${SOCIAL_FOLLOW_REQUEST},${MEALTIME_PAUSED})`)
      .gte("sent_at", new Date(now.getTime() - WEEK_MS).toISOString())
      .in("user_id", userIds),
    client.from("reviews").select("id").in("id", reviewIds),
    client
      .from("review_moderation_states")
      .select("review_id")
      .in("state", ["hidden", "removed"])
      .in("review_id", reviewIds),
    client
      .from("merchant_notification_preferences")
      .select("merchant_account_id, low_rating_alerts")
      .in("merchant_account_id", merchantAccountIds),
    client
      .from("user_activity_days")
      .select("user_id, first_seen_at, last_seen_at")
      .gte("activity_date", singaporeDate(new Date(now.getTime() - 24 * 60 * 60 * 1000)))
      .in("user_id", userIds),
  ]);

  if (lookupResults.some((result) => result.error)) {
    // Never infer preference/moderation/activity decisions from a failed read.
    const groups = new Map<number, string[]>();
    for (const job of jobs) {
      const attempts = Math.max(0, job.attempts - 1);
      groups.set(attempts, [...(groups.get(attempts) ?? []), job.id]);
    }
    for (const [attempts, ids] of groups)
      await writeJobs(ids, { status: "pending", attempts }, "sending");
    throw new Error("notification_lookup_failed");
  }
  const [prefs, tokens, dishes, recentSent, reviews, hiddenReviews, merchantPrefs, activeDays] =
    lookupResults.map((result) => result.data ?? []);

  const recentlyActiveUserIds = new Set(
    (activeDays ?? [])
      .filter((row) => {
        const seen = Date.parse(row.last_seen_at ?? row.first_seen_at ?? "");
        return Number.isFinite(seen) && now.getTime() - seen < RECENTLY_ACTIVE_MS;
      })
      .map((row) => row.user_id),
  );
  const prefsByUser = new Map((prefs ?? []).map((row) => [row.user_id, row]));
  const dishesById = new Map((dishes ?? []).map((row) => [row.id, row]));
  const liveReviewIds = new Set((reviews ?? []).map((row) => row.id));
  for (const row of hiddenReviews ?? []) liveReviewIds.delete(row.review_id);
  const lowRatingOffAccounts = new Set(
    (merchantPrefs ?? [])
      .filter((row) => row.low_rating_alerts === false)
      .map((row) => row.merchant_account_id),
  );
  const tokensByUser = new Map<string, { token: string; user_id: string; updated_at: string }[]>();
  for (const row of tokens ?? []) {
    tokensByUser.set(row.user_id, [...(tokensByUser.get(row.user_id) ?? []), row]);
  }
  const sentThisWeek = new Map<string, number>();
  for (const row of recentSent ?? []) {
    sentThisWeek.set(row.user_id, (sentThisWeek.get(row.user_id) ?? 0) + 1);
  }

  const results = { accepted: 0, unknown: 0, skipped: 0, deferred: 0, failed: 0 };

  // Jobs that are skipped or deferred send nothing, so their status updates are grouped by
  // identical fields and written once each after the loop instead of one UPDATE per job.
  const queuedFinishes = new Map<string, { fields: JsonObject; jobIds: string[] }>();
  const messages = [];
  const dispatched = new Map<string, { accepted: boolean; unknown: boolean }>();
  const eligible = [];
  const deadTokensToRemove = [];
  const dispatchFinishes = new Map<string, { fields: JsonObject; jobIds: string[] }>();
  const queueFinish = (jobId: string, fields: JsonObject) => {
    const key = JSON.stringify(fields);
    const group = queuedFinishes.get(key) ?? { fields, jobIds: [] };
    group.jobIds.push(jobId);
    queuedFinishes.set(key, group);
  };

  for (const job of jobs) {
    const now = new Date();
    const hour = singaporeHour(now);
    const pref = { ...DEFAULT_PREFERENCES, ...(prefsByUser.get(job.user_id) ?? {}) };
    const isWeeklyPicks = job.category === "weekly_picks";
    const isLowRating = job.category === MERCHANT_LOW_RATING;
    const isMealtime = job.category === MEALTIME;
    const isMealtimePaused = job.category === MEALTIME_PAUSED;
    const isSocial = job.category.startsWith("social_");
    const isFollowRequest = job.category === SOCIAL_FOLLOW_REQUEST;
    const dish = job.dish_id ? dishesById.get(job.dish_id) : null;
    let skipReason: string | null = null;

    if (!pref.push_enabled) skipReason = "master_push_off";
    else if (isLowRating && !merchantAlertsEnabled) skipReason = "merchant_alerts_disabled";
    else if (
      !isMealtimePaused &&
      (isLowRating
        ? lowRatingOffAccounts.has(job.merchant_account_id)
        : isSocial
          ? !pref.social_activity
          : isMealtime
            ? !pref.mealtime_suggestions
            : isWeeklyPicks
              ? !pref.weekly_picks
              : !pref.stall_updates)
    )
      skipReason = "opted_out";
    else if (
      now.getTime() - new Date(job.created_at).getTime() >
      (isMealtime ? MEALTIME_STALE_AFTER_MS : STALE_AFTER_MS)
    )
      skipReason = "stale";
    else if (isMealtime && recentlyActiveUserIds.has(job.user_id)) skipReason = "already_active";
    else if (
      isLowRating
        ? !liveReviewIds.has(job.review_id)
        : !isMealtime &&
          !isWeeklyPicks &&
          !isSocial &&
          !isMealtimePaused &&
          (!dish || isSoldOut(dish.availability_flags))
    )
      skipReason = "no_longer_relevant";
    else if (
      !isLowRating &&
      !isFollowRequest &&
      !isMealtimePaused &&
      (sentThisWeek.get(job.user_id) ?? 0) >= pref.weekly_cap
    )
      skipReason = "weekly_cap";
    else if (!(tokensByUser.get(job.user_id) ?? []).length) skipReason = "no_device";

    if (skipReason) {
      queueFinish(job.id, { status: "skipped", skip_reason: skipReason });
      continue;
    }

    // Merchant Centre has no quiet-hours setting, so low-rating alerts are sent right away.
    if (!isLowRating && isQuietHour(hour, pref.quiet_start_hour, pref.quiet_end_hour)) {
      queueFinish(job.id, { status: "pending", attempts: Math.max(0, job.attempts - 1) });
      continue;
    }

    eligible.push(job);
    for (const registration of tokensByUser.get(job.user_id) ?? []) {
      messages.push({ registration, job });
    }
    if (!isLowRating && !isFollowRequest && !isMealtimePaused) {
      sentThisWeek.set(job.user_id, (sentThisWeek.get(job.user_id) ?? 0) + 1);
    }
  }

  // The provider requires at most 100 messages per request, across jobs and devices.
  // Authorize each chunk against current preferences and registrations, and checkpoint
  // before transport to avoid resending after an uncertain result.
  for (let offset = 0; offset < messages.length; offset += 100) {
    const chunk = messages.slice(offset, offset + 100);
    const authorized =
      checked(
        // n-plus-one-ok: 100-message Expo Push API chunked batch RPC
        await client.rpc("prepare_notification_dispatch", {
          p_candidates: chunk.map(({ registration, job }) => ({
            job_id: job.id,
            locked_at: job.locked_at,
            token: registration.token,
            token_updated_at: registration.updated_at,
          })),
        }),
        "prepare_dispatch",
      ) ?? [];
    const authorizedKeys = new Set(authorized.map((row) => row.job_id + ":" + row.token));
    const prepared = chunk.filter(({ registration, job }) =>
      authorizedKeys.has(job.id + ":" + registration.token),
    );
    if (!prepared.length) continue;
    for (const { job } of prepared) {
      if (!dispatched.has(job.id)) dispatched.set(job.id, { accepted: false, unknown: false });
    }
    let tickets;
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        signal: AbortSignal.timeout(TIMEOUT_MS.push),
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          ...(expoAccessToken ? { Authorization: `Bearer ${expoAccessToken}` } : {}),
        },
        body: JSON.stringify(
          prepared.map(({ registration, job }) => ({
            to: registration.token,
            title: job.title,
            body: job.body,
            channelId: ANDROID_CHANNELS[job.category] ?? ANDROID_CHANNEL_ID,
            data: { url: job.deep_link, notificationId: job.id, category: job.category },
          })),
        ),
      });
      if (response.status >= 500) throw new Error("push_provider_uncertain");
      if (!response.ok) continue;
      const body = await response.json();
      tickets = Array.isArray(body?.data) ? body.data : [];
    } catch (error) {
      for (const { job } of prepared) dispatched.get(job.id).unknown = true;
      await reportFunctionError("send-notifications", error, { stage: "deliver_push" });
      continue;
    }
    const receipts = [];
    for (const [index, { registration, job }] of prepared.entries()) {
      const ticket = tickets[index];
      const outcome = dispatched.get(job.id);
      if (ticket?.status === "ok" && typeof ticket.id === "string" && ticket.id.length > 0) {
        outcome.accepted = true;
        receipts.push({
          job_id: job.id,
          ticket_id: ticket.id,
          token: registration.token,
          token_updated_at: registration.updated_at,
        });
      } else if (ticket?.details?.error === "DeviceNotRegistered") {
        deadTokensToRemove.push(registration);
      } else if (ticket?.status !== "error") {
        outcome.unknown = true;
      }
    }
    if (receipts.length) {
      try {
        checked(
          // n-plus-one-ok: batched receipt recording per 100-message Expo chunk
          await client.rpc("record_notification_ticket_batch", { p_tickets: receipts }),
          "record_tickets",
        );
      } catch (error) {
        for (const { job_id } of receipts) dispatched.get(job_id).unknown = true;
        await reportFunctionError("send-notifications", error, { stage: "record_tickets" });
      }
    }
  }

  for (const job of eligible) {
    const outcome = dispatched.get(job.id);
    if (!outcome) {
      queueFinish(job.id, { status: "skipped", skip_reason: "dispatch_ineligible" });
      continue;
    }
    let fields: JsonObject;
    if (outcome.unknown) {
      fields = { status: "delivery_unknown", skip_reason: "transport_unconfirmed" };
      results.unknown += 1;
    } else if (outcome.accepted) {
      fields = { status: "accepted", skip_reason: null };
      results.accepted += 1;
    } else {
      const exhausted = job.attempts >= MAX_ATTEMPTS;
      fields = {
        status: exhausted ? "failed" : "pending",
        sent_at: null,
        skip_reason: exhausted ? "send_failed" : null,
      };
      results.failed += 1;
    }
    const key = JSON.stringify(fields);
    const group = dispatchFinishes.get(key) ?? { fields, jobIds: [] };
    group.jobIds.push(job.id);
    dispatchFinishes.set(key, group);
  }

  await Promise.all([
    // n-plus-one-ok: one checked UPDATE per distinct outcome, not per job.
    ...[...queuedFinishes.values()].map(async ({ fields, jobIds }) => {
      await writeJobs(jobIds, fields, "sending");
      if (fields.status === "skipped") results.skipped += jobIds.length;
      else results.deferred += jobIds.length;
    }),
    ...[...dispatchFinishes.values()].map(({ fields, jobIds }) =>
      writeJobs(jobIds, fields, "delivery_unknown"),
    ),
  ]);

  if (deadTokensToRemove.length) {
    try {
      const unique = new Map(
        deadTokensToRemove.map((token) => [
          JSON.stringify([token.user_id, token.token, token.updated_at]),
          token,
        ]),
      );
      checked(
        await client.rpc("prune_notification_tokens", { p_tokens: [...unique.values()] }),
        "prune_tokens",
      );
    } catch (error) {
      await reportFunctionError("send-notifications", error, { stage: "prune_tokens" });
    }
  }

  return toJson(200, { claimed: jobs.length, delivered, feedbackAccepted, ...results });
});
