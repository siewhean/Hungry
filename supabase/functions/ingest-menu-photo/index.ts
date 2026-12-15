// @ts-nocheck
/* eslint-disable import/no-unresolved */
import { reportFunctionError, serveWithSentry } from "../_shared/sentry.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.52.0";
import { TIMEOUT_MS } from "../_shared/timeouts.ts";

type JsonObject = Record<string, unknown>;

interface ExtractionDish {
  name: string;
  price: number | null;
  modifiers: string[];
  extraction_confidence: number;
}

const OCR_STALE_AFTER_MS = 10 * 60 * 1000;

const ALLOWED_OCR_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/heic", "image/webp"]);

const BASE_CORS_HEADERS = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function getAllowedOrigins(): Set<string> {
  const raw = Deno.env.get("INGEST_MENU_PHOTO_ALLOWED_ORIGINS") ?? "";
  return new Set(
    raw
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

function resolveAllowedOrigin(request: Request, allowedOrigins: Set<string>): string | null {
  const origin = request.headers.get("origin") ?? "";
  if (!origin) {
    return "*";
  }
  return allowedOrigins.has(origin) ? origin : null;
}

function buildCorsHeaders(origin: string | null): HeadersInit {
  return {
    ...BASE_CORS_HEADERS,
    "Access-Control-Allow-Origin": origin ?? "null",
    Vary: "Origin",
  };
}

function toJson(status: number, body: JsonObject, origin: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...buildCorsHeaders(origin), "Content-Type": "application/json" },
  });
}

function toPriceCents(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const cents = Math.round(value * 100);
  return cents <= 2_147_483_647 ? cents : null;
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function fallbackExtract(text: string): ExtractionDish[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 3);

  const extracted: ExtractionDish[] = [];
  for (const line of lines.slice(0, 25)) {
    const priceMatch = line.match(/(?:\s+|\.{2,}|(?=S?\$))(?:S?\$\s*)?(\d+(?:\.\d{1,2})?)$/i);
    const parsedPrice = priceMatch ? Number(priceMatch[1]) : null;
    const price = Number.isFinite(parsedPrice) ? parsedPrice : null;
    const name = (priceMatch ? line.slice(0, priceMatch.index) : line)
      .replace(/[.]{2,}/g, " ")
      .trim();
    if (name.length < 2) continue;
    extracted.push({
      name,
      price,
      modifiers: [],
      extraction_confidence: price !== null ? 0.72 : 0.56,
    });
  }
  return extracted;
}

async function runVision(visionApiKey: string, imageBase64: string): Promise<string> {
  const endpoint = `https://vision.googleapis.com/v1/images:annotate?key=${visionApiKey}`;
  const response = await fetch(endpoint, {
    signal: AbortSignal.timeout(TIMEOUT_MS.vision),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requests: [
        {
          image: { content: imageBase64 },
          features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
          imageContext: { languageHints: ["zh-Hans", "zh-Hant", "en"] },
        },
      ],
    }),
  });
  if (!response.ok) {
    throw new Error(`Vision request failed: ${response.status}`);
  }
  const payload = (await response.json()) as JsonObject;
  const first = Array.isArray(payload.responses)
    ? (payload.responses[0] as JsonObject | undefined)
    : undefined;
  const text =
    (first?.fullTextAnnotation as JsonObject | undefined)?.text ||
    (first?.textAnnotations as JsonObject[] | undefined)?.[0]?.description ||
    "";
  return typeof text === "string" ? text : "";
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(""));
}

function assertValidOcrImageType(response: Response): void {
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!contentType || !ALLOWED_OCR_IMAGE_TYPES.has(contentType)) {
    throw new Error(`invalid_ocr_image_type:${contentType ?? "missing"}`);
  }
}

async function runLlmExtraction(apiKey: string, text: string): Promise<ExtractionDish[] | null> {
  if (!apiKey) return null;
  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
    {
      signal: AbortSignal.timeout(TIMEOUT_MS.ai),
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text:
                  "Extract menu items from OCR text. Return ONLY strict JSON array with fields: name (string), price (number|null), modifiers (string[]), extraction_confidence (0..1). OCR text:\n" +
                  text,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0,
        },
      }),
    },
  );
  if (!response.ok) {
    return null;
  }
  const payload = (await response.json()) as JsonObject;
  const textPayload =
    ((payload.candidates as JsonObject[] | undefined)?.[0]?.content as JsonObject | undefined)
      ?.parts?.[0]?.text ?? "";
  if (typeof textPayload !== "string" || textPayload.trim().length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(textPayload) as ExtractionDish[];
    if (!Array.isArray(parsed)) return null;
    return parsed
      .map((item) => ({
        name: String(item?.name ?? "").trim(),
        price: typeof item?.price === "number" ? item.price : null,
        modifiers: Array.isArray(item?.modifiers)
          ? item.modifiers.map((m) => String(m).trim()).filter(Boolean)
          : [],
        extraction_confidence: clampConfidence(Number(item?.extraction_confidence ?? 0.5)),
      }))
      .filter((item) => item.name.length > 0);
  } catch {
    return null;
  }
}

serveWithSentry("ingest-menu-photo", async (request) => {
  const allowedOrigin = resolveAllowedOrigin(request, getAllowedOrigins());
  if (request.method === "OPTIONS") {
    if (!allowedOrigin) {
      return toJson(403, { error: "forbidden_origin" }, null);
    }
    return new Response("ok", { headers: buildCorsHeaders(allowedOrigin) });
  }
  if (!allowedOrigin) {
    return toJson(403, { error: "forbidden_origin" }, null);
  }
  if (request.method !== "POST") {
    return toJson(405, { error: "method_not_allowed" }, allowedOrigin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const visionApiKey = Deno.env.get("GOOGLE_CLOUD_VISION_API_KEY") ?? "";
  const llmApiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error("ingest-menu-photo missing Supabase environment");
    return toJson(500, { error: "missing_supabase_env" }, allowedOrigin);
  }
  if (!visionApiKey) {
    console.error("ingest-menu-photo missing Google Vision API key");
    return toJson(500, { error: "missing_vision_api_key" }, allowedOrigin);
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return toJson(401, { error: "missing_authorization" }, allowedOrigin);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  const callerUserId = userData?.user?.id;
  if (userError || !callerUserId) {
    return toJson(401, { error: "invalid_authorization" }, allowedOrigin);
  }

  const body = (await request.json().catch(() => ({}))) as JsonObject;
  const submissionId = String(body.submissionId ?? "").trim();
  if (!submissionId) {
    return toJson(400, { error: "submission_id_required" }, allowedOrigin);
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: submission, error: submissionError } = await client
    .from("menu_photo_submissions")
    .select(
      "id, venue_id, building_id, submitted_by, storage_bucket, storage_path, ocr_attempts, ocr_status, updated_at, vision_response",
    )
    .eq("id", submissionId)
    .maybeSingle();
  if (submissionError || !submission) {
    return toJson(404, { error: "submission_not_found" }, allowedOrigin);
  }
  if (String(submission.submitted_by) !== callerUserId) {
    return toJson(403, { error: "forbidden_submission" }, allowedOrigin);
  }
  if (["succeeded", "skipped"].includes(String(submission.ocr_status))) {
    const count = Number(submission.vision_response?.extractedCount ?? 0);
    return toJson(200, {
      ok: true,
      submissionId,
      extracted: Number.isInteger(count) && count >= 0 ? count : 0,
    }, allowedOrigin);
  }
  const attempts = Number(submission.ocr_attempts ?? 0);
  const staleProcessing =
    submission.ocr_status === "processing" &&
    Date.parse(submission.updated_at) <= Date.now() - OCR_STALE_AFTER_MS;
  if (!staleProcessing && !["pending", "failed"].includes(String(submission.ocr_status ?? "pending"))) {
    return toJson(409, { error: "submission_not_queued" }, allowedOrigin);
  }
  if (attempts >= 3) {
    if (staleProcessing) {
      // The last worker ran out of time. Fence any late response by ending its processing state.
      const { error } = await client
        .from("menu_photo_submissions")
        .update({ ocr_status: "failed", ocr_error: "Processing retry limit reached." })
        .eq("id", submissionId)
        .eq("submitted_by", callerUserId)
        .eq("ocr_status", "processing")
        .eq("ocr_attempts", attempts)
        .eq("updated_at", submission.updated_at);
      if (error) return toJson(500, { error: "ocr_status_update_failed" }, allowedOrigin);
    }
    return toJson(429, { error: "ocr_retry_limit_exceeded" }, allowedOrigin);
  }

  const { data: rateAllowed, error: rateLimitError } = await client.rpc(
    "app_can_make_user_request",
    {
      p_actor_user_id: callerUserId,
      p_action: "ingest-menu-photo",
      p_limit: 10,
    },
  );
  if (rateLimitError || rateAllowed !== true) {
    return toJson(429, { error: "rate_limited" }, allowedOrigin);
  }

  // The photo is sent to Google (Cloud Vision, then Gemini), so the person must have allowed AI
  // features in the app (App Review 5.1.2(i)). Checked here as well as in the app so an old or
  // modified build cannot send a photo without it.
  const { data: consentRow, error: consentError } = await client
    .from("privacy_settings")
    .select("ai_search_consent")
    .eq("user_id", callerUserId)
    .maybeSingle();
  if (consentError) {
    return toJson(500, { error: "consent_lookup_failed" }, allowedOrigin);
  }
  if (consentRow?.ai_search_consent !== true) {
    return toJson(403, { error: "ai_search_consent_required" }, allowedOrigin);
  }

  const ocrJobId = crypto.randomUUID();
  // race-ok: match the observed attempt count and, during recovery, the unchanged processing row.
  let claim = client
    .from("menu_photo_submissions")
    .update({
      ocr_status: "processing",
      ocr_attempts: attempts + 1,
      ocr_job_id: ocrJobId,
      ocr_error: null,
    })
    .eq("id", submissionId)
    .eq("submitted_by", callerUserId)
    .eq("ocr_attempts", attempts)
    .lt("ocr_attempts", 3);
  claim = staleProcessing
    ? claim.eq("ocr_status", "processing").eq("updated_at", submission.updated_at)
    : claim.in("ocr_status", ["pending", "failed"]);
  const { data: processingSubmission, error: claimError } = await claim
    .select(
      "id, venue_id, building_id, submitted_by, storage_bucket, storage_path, ocr_attempts, ocr_status",
    )
    .maybeSingle();
  if (claimError || !processingSubmission) {
    return toJson(409, { error: "submission_not_queued" }, allowedOrigin);
  }

  try {
    const signed = await client.storage
      .from(String(processingSubmission.storage_bucket))
      .createSignedUrl(String(processingSubmission.storage_path), 120);
    if (signed.error || !signed.data?.signedUrl) {
      throw new Error(signed.error?.message ?? "signed_url_failed");
    }

    const imageResponse = await fetch(signed.data.signedUrl, {
      signal: AbortSignal.timeout(TIMEOUT_MS.photoDownload),
    });
    if (!imageResponse.ok) {
      throw new Error(`image_fetch_failed:${imageResponse.status}`);
    }
    assertValidOcrImageType(imageResponse);
    const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());
    const imageBase64 = bytesToBase64(imageBytes);

    const ocrText = await runVision(visionApiKey, imageBase64);
    // The AI step is optional: if it times out, fall back to the plain OCR text parse.
    const llmResult = await runLlmExtraction(llmApiKey, ocrText).catch(async (llmError) => {
      await reportFunctionError(
        "ingest-menu-photo",
        llmError,
        { stage: "llm_extraction" },
        request,
      );
      return null;
    });
    const extracted = (
      llmResult && llmResult.length > 0 ? llmResult : fallbackExtract(ocrText)
    ).slice(0, 50);

    const { data: extractedCount, error: completionError } = await client.rpc(
      "app_finish_menu_photo_ingestion",
      {
        p_submission_id: submissionId,
        p_submitted_by: callerUserId,
        p_ocr_job_id: ocrJobId,
        p_items: extracted.map((dish) => ({
          name: dish.name,
          price_cents: toPriceCents(dish.price),
          modifiers: dish.modifiers,
          extraction_confidence: clampConfidence(dish.extraction_confidence),
        })),
        p_ocr_text: ocrText,
      },
    );
    if (completionError || !Number.isInteger(extractedCount)) {
      throw completionError ?? new Error("invalid_ocr_completion_response");
    }

    return toJson(200, { ok: true, submissionId, extracted: extractedCount }, allowedOrigin);
  } catch (error) {
    await reportFunctionError("ingest-menu-photo", error, { stage: "ocr_pipeline" }, request);
    // A response can fail after the transaction commits. Never overwrite a completed or newer job.
    const { error: statusError } = await client
      .from("menu_photo_submissions")
      .update({
        ocr_status: "failed",
        ocr_error: "Processing failed. Please try again.",
        processed_at: new Date().toISOString(),
      })
      .eq("id", submissionId)
      .eq("submitted_by", callerUserId)
      .eq("ocr_status", "processing")
      .eq("ocr_job_id", ocrJobId);
    if (statusError) {
      await reportFunctionError("ingest-menu-photo", statusError, { stage: "mark_failed" }, request);
    }

    return toJson(500, { error: "ocr_pipeline_failed" }, allowedOrigin);
  }
});
