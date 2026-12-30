// @ts-nocheck
/* eslint-disable import/no-unresolved */
import { reportFunctionError, serveWithSentry } from "../_shared/sentry.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.52.0";
import { TIMEOUT_MS } from "../_shared/timeouts.ts";

type JsonObject = Record<string, unknown>;

interface ExtractionDish {
  name: string;
  price: number | null;
  section?: string | null;
  modifiers: string[];
  extraction_confidence: number;
}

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

function normalizeName(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, " ");
}

function toPriceCents(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

function clampConfidence(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function textToVector(text: string, price: number | null): number[] {
  const dimensions = 32;
  const vector = new Array<number>(dimensions + 1).fill(0);
  const normalized = normalizeName(text);
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    vector[i % dimensions] += code / 255;
  }
  vector[dimensions] = price ?? 0;
  return vector;
}

function cosineSimilarity(left: number[], right: number[]): number {
  let dot = 0;
  let leftMag = 0;
  let rightMag = 0;
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    dot += l * r;
    leftMag += l * l;
    rightMag += r * r;
  }
  if (leftMag === 0 || rightMag === 0) return 0;
  return dot / (Math.sqrt(leftMag) * Math.sqrt(rightMag));
}

// A price on a menu line: the number after "$" first, then a number with cents, then a whole
// number that ends the line ("Laksa 6"). A count such as "2 pc" earlier in the line is not a price.
const PRICE_PATTERNS = [/S?\$\s*(\d+(?:\.\d{1,2})?)/i, /(\d+\.\d{2})(?!\d)/, /(\d+)\s*$/];

function findPrice(raw: string): { value: number; token: string } | null {
  for (const pattern of PRICE_PATTERNS) {
    const match = raw.match(pattern);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value)) return { value, token: match[0] };
  }
  return null;
}

function normalizeSection(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 32);
  if (cleaned.length < 2 || /^\d+(?:[.,]\d+)?$/.test(cleaned)) return null;
  return cleaned;
}

function fallbackExtract(text: string): ExtractionDish[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 2 && /[A-Za-z\u4e00-\u9fff]/.test(line));

  const extracted: ExtractionDish[] = [];
  let currentSection: string | null = null;
  for (let i = 0; i < lines.length && extracted.length < 50; i += 1) {
    const line = lines[i];
    const found = findPrice(line);
    const price = found?.value ?? null;
    const name = (found ? line.replace(found.token, " ") : line)
      .replace(/[.]{2,}|[_|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length < 2) continue;

    // A short unpriced line followed by a priced item is treated as the menu section heading.
    if (price === null && name.length <= 32) {
      const hasUpcomingPricedLine = lines
        .slice(i + 1, i + 4)
        .some((nextLine) => findPrice(nextLine) !== null);
      if (hasUpcomingPricedLine) {
        currentSection = normalizeSection(name);
        continue;
      }
    }

    extracted.push({
      name,
      price,
      ...(currentSection ? { section: currentSection } : {}),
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

// Open-source reader on the same server (Tesseract, see ops/oci/hungry-prod/ocr). Used when no
// Google Vision key is set, so reading a menu photo costs nothing and the photo stays on the server.
async function runLocalOcr(
  ocrUrl: string,
  ocrToken: string,
  imageBytes: Uint8Array,
  contentType: string,
): Promise<string> {
  const response = await fetch(`${ocrUrl.replace(/\/+$/, "")}/ocr`, {
    signal: AbortSignal.timeout(TIMEOUT_MS.vision),
    method: "POST",
    headers: { "Content-Type": contentType, "X-OCR-Token": ocrToken },
    body: imageBytes,
  });
  if (!response.ok) {
    throw new Error(`Local OCR request failed: ${response.status}`);
  }
  const payload = (await response.json()) as JsonObject;
  return typeof payload.text === "string" ? payload.text : "";
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
  }
  return btoa(chunks.join(""));
}

function assertValidOcrImageType(response: Response): string {
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!contentType || !ALLOWED_OCR_IMAGE_TYPES.has(contentType)) {
    throw new Error(`invalid_ocr_image_type:${contentType ?? "missing"}`);
  }
  return contentType;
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
                  "Extract menu items from OCR text. Return ONLY strict JSON array with fields: name (string), price (number|null), section (string|null — exact menu section heading above the dish as printed, or null), modifiers (string[]), extraction_confidence (0..1). OCR text:\n" +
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
        section: normalizeSection(item?.section),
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
  const ocrUrl = Deno.env.get("OCR_URL") ?? "";
  const ocrToken = Deno.env.get("OCR_TOKEN") ?? "";
  const useLocalOcr = !visionApiKey && Boolean(ocrUrl && ocrToken);
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error("ingest-menu-photo missing Supabase environment");
    return toJson(500, { error: "missing_supabase_env" }, allowedOrigin);
  }
  if (!visionApiKey && !useLocalOcr) {
    console.error("ingest-menu-photo has no Google Vision API key and no local OCR reader");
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
      "id, venue_id, building_id, submitted_by, storage_bucket, storage_path, ocr_attempts, ocr_status",
    )
    .eq("id", submissionId)
    .maybeSingle();
  if (submissionError || !submission) {
    return toJson(404, { error: "submission_not_found" }, allowedOrigin);
  }
  if (String(submission.submitted_by) !== callerUserId) {
    return toJson(403, { error: "forbidden_submission" }, allowedOrigin);
  }
  if (!["pending", "failed"].includes(String(submission.ocr_status ?? "pending"))) {
    return toJson(409, { error: "submission_not_queued" }, allowedOrigin);
  }
  if (Number(submission.ocr_attempts ?? 0) >= 3) {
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
  // race-ok: compare-and-set below, the UPDATE only matches the status and attempt count just read
  const { data: processingSubmission, error: claimError } = await client
    .from("menu_photo_submissions")
    .update({
      ocr_status: "processing",
      ocr_attempts: Number(submission.ocr_attempts ?? 0) + 1,
      ocr_job_id: ocrJobId,
      ocr_error: null,
    })
    .eq("id", submissionId)
    .eq("submitted_by", callerUserId)
    .in("ocr_status", ["pending", "failed"])
    .eq("ocr_attempts", Number(submission.ocr_attempts ?? 0))
    .lt("ocr_attempts", 3)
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
    const imageType = assertValidOcrImageType(imageResponse);
    const imageBytes = new Uint8Array(await imageResponse.arrayBuffer());

    const ocrText = useLocalOcr
      ? await runLocalOcr(ocrUrl, ocrToken, imageBytes, imageType)
      : await runVision(visionApiKey, bytesToBase64(imageBytes));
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

    const { data: existingRows } = await client
      .from("dishes_draft")
      .select("id, name, price_cents, extraction_confidence, confidence_bumps")
      .eq("venue_id", processingSubmission.venue_id)
      .in("review_status", ["pending", "accepted", "edited"]);

    const existing = Array.isArray(existingRows) ? existingRows : [];

    // Matches against existing drafts are collected and written in one statement, and the new
    // drafts in one insert, instead of one round trip per extracted dish.
    const matches = new Map<string, { confidence: number; bumps: number }>();
    const newDrafts: JsonObject[] = [];

    for (const dish of extracted) {
      const normalizedName = normalizeName(dish.name);
      if (!normalizedName) continue;

      const currentVector = textToVector(normalizedName, dish.price);
      let bestMatch: JsonObject | null = null;
      let bestScore = 0;

      for (const row of existing) {
        const candidateName = String(row.name ?? "");
        const candidatePrice =
          typeof row.price_cents === "number" ? Number(row.price_cents) / 100 : null;
        const score = cosineSimilarity(currentVector, textToVector(candidateName, candidatePrice));
        if (score > bestScore) {
          bestScore = score;
          bestMatch = row as JsonObject;
        }
      }

      if (bestMatch && bestScore > 0.9) {
        const matchId = String(bestMatch.id);
        const previous = matches.get(matchId);
        matches.set(matchId, {
          confidence: Math.max(
            previous?.confidence ?? Number(bestMatch.extraction_confidence ?? 0),
            clampConfidence(dish.extraction_confidence),
          ),
          bumps: (previous?.bumps ?? 0) + 1,
        });
        continue;
      }

      const modifiers = [...dish.modifiers];
      if (
        dish.section &&
        !modifiers.some((item) => item.toLowerCase().startsWith("section:"))
      ) {
        modifiers.push(`section:${dish.section}`);
      }

      newDrafts.push({
        venue_id: processingSubmission.venue_id,
        building_id: processingSubmission.building_id,
        source_photo_id: processingSubmission.id,
        name: dish.name,
        name_normalized: normalizedName,
        price_cents: toPriceCents(dish.price),
        modifiers,
        ocr_raw_text: ocrText,
        extraction_confidence: clampConfidence(dish.extraction_confidence),
        review_status: "pending",
      });
    }

    if (matches.size > 0) {
      const { error: matchError } = await client.rpc("apply_menu_draft_matches", {
        p_matches: [...matches].map(([id, match]) => ({ id, ...match })),
      });
      if (matchError) throw matchError;
    }
    if (newDrafts.length > 0) {
      const { error: insertError } = await client.from("dishes_draft").insert(newDrafts);
      if (insertError) throw insertError;
    }

    // A failed final update would leave the submission 'processing' forever behind a success
    // response, so it fails the request instead (the catch reports it and marks it failed).
    const { error: finalStatusError } = await client
      .from("menu_photo_submissions")
      .update({
        ocr_status: extracted.length > 0 ? "succeeded" : "skipped",
        processed_at: new Date().toISOString(),
        vision_response: { textPreview: ocrText.slice(0, 1200), extractedCount: extracted.length },
        ocr_error: null,
      })
      .eq("id", submissionId);
    if (finalStatusError) throw finalStatusError;

    return toJson(200, { ok: true, submissionId, extracted: extracted.length }, allowedOrigin);
  } catch (error) {
    await reportFunctionError("ingest-menu-photo", error, { stage: "ocr_pipeline" }, request);
    await client
      .from("menu_photo_submissions")
      .update({
        ocr_status: "failed",
        ocr_error: "Processing failed. Please try again.",
        processed_at: new Date().toISOString(),
      })
      .eq("id", submissionId);

    return toJson(500, { error: "ocr_pipeline_failed" }, allowedOrigin);
  }
});
