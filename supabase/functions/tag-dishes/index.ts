// @ts-nocheck
/* eslint-disable import/no-unresolved */
import { reportFunctionError, serveWithSentry } from "../_shared/sentry.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.52.0";
import { timingSafeEqual } from "../_shared/timingSafeEqual.ts";
import { type AiSettings, generateJson, resolveAi } from "../_shared/aiProvider.ts";
import {
  applyDishModifierDeltas,
  BATCH_OUTPUT_SCHEMA,
  type BatchTaggingCandidate,
  buildBatchTaggingPrompt,
  DIETARY_FLAGS,
  FLAVOR_TAGS,
  normalizeDishArchetype,
  SYSTEM_PROMPT,
  TASTE_AXES,
  type TasteAxisScores,
  validateAndSanitizeTasteTag,
} from "../_shared/tasteTagging.ts";

type JsonObject = Record<string, unknown>;

const AUTO_APPLY_CONFIDENCE = 0.7;
const MAX_DISHES_PER_RUN = 250;
const ARCHETYPE_BATCH_SIZE = 25;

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
  if (!Number.isFinite(parsed)) return 50;
  return Math.min(MAX_DISHES_PER_RUN, Math.max(1, Math.floor(parsed)));
}

function clamp(value: unknown, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
}

function resolveSourceName(provider: string): string {
  return provider === "anthropic" ? "claude_tagging_v2" : "gemini_tagging_v2";
}

async function tagArchetypeBatch(
  ai: AiSettings,
  batch: BatchTaggingCandidate[],
): Promise<Map<string, JsonObject>> {
  const result = await generateJson(ai, {
    system: SYSTEM_PROMPT,
    user: buildBatchTaggingPrompt(batch),
    schema: BATCH_OUTPUT_SCHEMA,
    maxOutputTokens: 8000,
  });
  const byKey = new Map<string, JsonObject>();
  const items = Array.isArray(result?.items) ? result.items : [];
  for (const item of items) {
    if (item && typeof item === "object" && typeof item.archetype_key === "string") {
      byKey.set(item.archetype_key, item as JsonObject);
    }
  }
  return byKey;
}

serveWithSentry("tag-dishes", async (request) => {
  if (request.method !== "POST") {
    return toJson(405, { error: "method_not_allowed" });
  }

  const workerToken = Deno.env.get("TASTE_TAGGING_WORKER_TOKEN") ?? "";
  if (!workerToken || !timingSafeEqual(getBearerToken(request), workerToken)) {
    return toJson(401, { error: "unauthorized" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    return toJson(500, { error: "missing_supabase_env" });
  }
  const ai = resolveAi((name) => Deno.env.get(name));
  if (ai.problem) {
    return toJson(500, { error: ai.problem });
  }

  const source = resolveSourceName(ai.provider);
  const payload = (await request.json().catch(() => ({}))) as JsonObject;
  const limit = parseLimit(payload.limit);
  const planningAreas = Array.isArray(payload.planningAreas)
    ? payload.planningAreas.map((v) => String(v).trim()).filter(Boolean)
    : null;

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: dishes, error: listError } = await client.rpc("dishes_needing_taste_tags", {
    p_limit: limit,
    p_source: source,
    p_planning_areas: planningAreas && planningAreas.length > 0 ? planningAreas : null,
  });
  if (listError) {
    return toJson(500, { error: "list_failed", detail: listError.message });
  }

  const rows = (dishes ?? []) as JsonObject[];
  const groups = new Map<
    string,
    {
      candidate: BatchTaggingCandidate;
      entries: Array<{ dish: JsonObject; modifiers: ReturnType<typeof normalizeDishArchetype>["modifiers"] }>;
    }
  >();

  for (const dish of rows) {
    const norm = normalizeDishArchetype(
      String(dish.dish_name ?? ""),
      dish.description ? String(dish.description) : null,
      null,
    );
    const existing = groups.get(norm.archetypeKey);
    if (existing) {
      existing.entries.push({ dish, modifiers: norm.modifiers });
    } else {
      groups.set(norm.archetypeKey, {
        candidate: {
          archetypeKey: norm.archetypeKey,
          canonicalName: norm.canonicalName,
          sampleVenue: dish.venue_name ? String(dish.venue_name) : undefined,
          description: dish.description ? String(dish.description) : null,
          tasteTags: Array.isArray(dish.taste_tags) ? dish.taste_tags.map(String) : [],
          price: Number(dish.price) || null,
        },
        entries: [{ dish, modifiers: norm.modifiers }],
      });
    }
  }

  const uniqueCandidates = Array.from(groups.values()).map((g) => g.candidate);
  const summary = {
    dishes_fetched: rows.length,
    unique_archetypes: uniqueCandidates.length,
    tagged: 0,
    auto_applied: 0,
    needs_review: 0,
    skipped: 0,
    failed: 0,
    sanity_adjusted: 0,
  };

  const flavorTagPayloads: JsonObject[] = [];
  const vectorPayloads: JsonObject[] = [];
  const nowIso = new Date().toISOString();

  for (let i = 0; i < uniqueCandidates.length; i += ARCHETYPE_BATCH_SIZE) {
    const batch = uniqueCandidates.slice(i, i + ARCHETYPE_BATCH_SIZE);
    let batchResults: Map<string, JsonObject>;
    try {
      batchResults = await tagArchetypeBatch(ai, batch);
    } catch (error) {
      summary.failed += batch.length;
      await reportFunctionError("tag-dishes", error, { batchStart: i, batchSize: batch.length });
      continue;
    }

    for (const candidate of batch) {
      const group = groups.get(candidate.archetypeKey);
      const rawResult = batchResults.get(candidate.archetypeKey);
      if (!group || !rawResult) {
        summary.skipped += group?.entries.length ?? 1;
        continue;
      }

      const baseScores = Object.fromEntries(
        TASTE_AXES.map((axis) => [axis, clamp(rawResult[axis], 0, 10)]),
      ) as TasteAxisScores;
      const baseConfidence = clamp(rawResult.confidence, 0, 1);
      const flavorTags = (Array.isArray(rawResult.flavor_tags) ? rawResult.flavor_tags : [])
        .filter((tag) => FLAVOR_TAGS.includes(String(tag)))
        .slice(0, 6);
      const dietaryFlags = (Array.isArray(rawResult.dietary_flags) ? rawResult.dietary_flags : []).filter(
        (flag) => DIETARY_FLAGS.includes(String(flag)),
      );
      const rationale = String(rawResult.rationale ?? "").slice(0, 500);

      for (const { dish, modifiers } of group.entries) {
        const modifiedScores = applyDishModifierDeltas(baseScores, modifiers);
        const sanitized = validateAndSanitizeTasteTag(
          {
            name: String(dish.dish_name ?? ""),
            description: dish.description ? String(dish.description) : null,
          },
          modifiedScores,
          baseConfidence,
        );
        if (sanitized.adjusted) summary.sanity_adjusted += 1;
        const vecArr = TASTE_AXES.map((axis) => sanitized.scores[axis]);

        flavorTagPayloads.push({
          dish_id: dish.dish_id,
          tag_slug: "taste_profile",
          source,
          model: ai.model,
          suggested_vector: `[${vecArr.join(",")}]`,
          suggested_flavor_tags: flavorTags,
          suggested_dietary_flags: dietaryFlags,
          confidence: sanitized.confidence,
          rationale,
          status: sanitized.confidence >= AUTO_APPLY_CONFIDENCE ? "applied" : "pending",
          updated_at: nowIso,
        });

        summary.tagged += 1;
        if (sanitized.confidence >= AUTO_APPLY_CONFIDENCE) {
          vectorPayloads.push({
            dish_id: dish.dish_id,
            sweet: sanitized.scores.sweet,
            spicy: sanitized.scores.spicy,
            sour: sanitized.scores.sour,
            salty: sanitized.scores.salty,
            rich: sanitized.scores.rich,
            aromatic: sanitized.scores.aromatic,
            confidence: sanitized.confidence,
            source,
            updated_at: nowIso,
          });
          summary.auto_applied += 1;
        } else {
          summary.needs_review += 1;
        }
      }
    }
  }

  // Batch upserts (no N+1 per-dish DB writes).
  if (flavorTagPayloads.length > 0) {
    const { error: tagUpsertError } = await client
      .from("dish_flavor_tags")
      .upsert(flavorTagPayloads, { onConflict: "dish_id,tag_slug,source" });
    if (tagUpsertError) {
      await reportFunctionError("tag-dishes", tagUpsertError, { phase: "upsert_flavor_tags" });
      return toJson(500, { error: "tag_upsert_failed", detail: tagUpsertError.message });
    }
  }

  if (vectorPayloads.length > 0) {
    const { error: vecUpsertError } = await client
      .from("dish_taste_vectors")
      .upsert(vectorPayloads, { onConflict: "dish_id" });
    if (vecUpsertError) {
      await reportFunctionError("tag-dishes", vecUpsertError, { phase: "upsert_taste_vectors" });
      return toJson(500, { error: "vector_upsert_failed", detail: vecUpsertError.message });
    }
  }

  return toJson(200, { ok: true, model: ai.model, source, ...summary });
});
