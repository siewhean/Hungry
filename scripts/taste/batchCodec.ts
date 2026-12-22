/**
 * Pure codec helpers for zero-API-key (Option B) dish taste batch export/import.
 */
import {
  TASTE_AXES,
  SYSTEM_PROMPT,
  applyDishModifierDeltas,
  validateAndSanitizeTasteTag,
} from "../../supabase/functions/_shared/tasteTagging";

function clamp(value, min, max) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
}

export function buildWebChatPrompt(batchNumber, totalBatches, archetypes) {
  const header = [
    `# Hungry 6-Axis Dish Taste Batch ${String(batchNumber).padStart(2, "0")} / ${String(totalBatches).padStart(2, "0")} (${archetypes.length} dishes)`,
    "",
    "Copy everything below and paste into Gemini, ChatGPT, or Claude web chat.",
    "Save the assistant's JSON reply into `responses/batch-" +
      String(batchNumber).padStart(2, "0") +
      ".json`.",
    "",
    "---",
    "",
    SYSTEM_PROMPT.trim(),
    "",
    "## Output Format (STRICT JSON ARRAY ONLY)",
    "Return ONLY a JSON array (no markdown commentary needed) with one object per input `k`:",
    '[{"k":"<exact_k>","s":[sweet,spicy,sour,salty,rich,aromatic],"c":0.85}]',
    "- `s` must be 6 numbers in `[0..10]` (0.5 increments) in exact order: `[sweet, spicy, sour, salty, rich, aromatic]`.",
    "- `c` is confidence in `[0..1]` (`>= 0.70` for recognizable dishes, `< 0.70` if ambiguous).",
    "",
    "## Dishes to Score",
  ];

  const rows = archetypes.map((a) => {
    const parts = [`k="${a.archetypeKey}"`, `dish="${a.canonicalName}"`];
    if (a.foodCategory) parts.push(`cat="${a.foodCategory}"`);
    if (a.sampleVenue) parts.push(`stall="${a.sampleVenue}"`);
    if (a.sampleDescription) {
      parts.push(`desc="${String(a.sampleDescription).replace(/\s+/g, " ").slice(0, 100)}"`);
    }
    return `- ${parts.join(" | ")}`;
  });

  return [...header, ...rows, ""].join("\n");
}

/**
 * Extracts a JSON array or `{ items: [...] }` from raw web-chat output
 * (supports ```json fences, leading/trailing prose, compact `{ k, s, c }`,
 * and verbose `{ archetype_key, sweet..aromatic, confidence }`).
 */
export function parseWebChatResponse(rawText) {
  const text = String(rawText ?? "").trim();
  if (!text) return [];

  const candidates = [];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match;
  while ((match = fenceRegex.exec(text)) !== null) {
    candidates.push(match[1].trim());
  }
  candidates.push(text);

  let parsed: unknown = null;
  for (const candidate of candidates) {
    try {
      parsed = JSON.parse(candidate);
      break;
    } catch {
      // Also support multiple consecutive JSON arrays pasted in one file (e.g. batch 2-15).
      const multi = candidate.replace(/\]\s*\[/g, ",");
      try {
        const firstBracket = multi.indexOf("[");
        const lastBracket = multi.lastIndexOf("]");
        if (firstBracket !== -1 && lastBracket > firstBracket) {
          parsed = JSON.parse(multi.slice(firstBracket, lastBracket + 1));
          break;
        }
      } catch {
        // continue trying
      }
    }
  }

  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
      ? parsed.items
      : [];

  const normalized = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const key = typeof item.k === "string" ? item.k : item.archetype_key;
    if (!key) continue;

    let scores;
    if (Array.isArray(item.s) && item.s.length === 6) {
      scores = {
        sweet: clamp(item.s[0], 0, 10),
        spicy: clamp(item.s[1], 0, 10),
        sour: clamp(item.s[2], 0, 10),
        salty: clamp(item.s[3], 0, 10),
        rich: clamp(item.s[4], 0, 10),
        aromatic: clamp(item.s[5], 0, 10),
      };
    } else if (TASTE_AXES.every((axis) => Number.isFinite(Number(item[axis])))) {
      scores = {
        sweet: clamp(item.sweet, 0, 10),
        spicy: clamp(item.spicy, 0, 10),
        sour: clamp(item.sour, 0, 10),
        salty: clamp(item.salty, 0, 10),
        rich: clamp(item.rich, 0, 10),
        aromatic: clamp(item.aromatic, 0, 10),
      };
    } else {
      continue;
    }

    const confidence = clamp(item.c ?? item.confidence ?? 0.8, 0, 1);
    normalized.push({ archetypeKey: key, scores, confidence });
  }
  return normalized;
}

/**
 * Expands scored canonical archetypes across all matching dishes in manifest,
 * applying modifier deltas and deterministic sanity guardrails.
 */
export function expandScoredArchetypes(manifest, scoredEntries, minConfidence = 0.7) {
  const byKey = new Map();
  for (const entry of scoredEntries) {
    byKey.set(entry.archetypeKey, entry);
  }

  const rows = [];
  let matchedArchetypes = 0;
  let skippedLowConfidence = 0;
  let sanityAdjusted = 0;

  for (const archetype of manifest.archetypes ?? []) {
    const scored = byKey.get(archetype.archetypeKey);
    if (!scored) continue;
    matchedArchetypes += 1;

    for (const dish of archetype.dishes ?? []) {
      const modScores = applyDishModifierDeltas(scored.scores, dish.modifiers ?? []);
      const sanitized = validateAndSanitizeTasteTag(
        {
          name: dish.dish_name,
          description: dish.description,
          foodCategory: dish.food_type,
        },
        modScores,
        scored.confidence,
      );
      if (sanitized.adjusted) sanityAdjusted += 1;
      if (sanitized.confidence < minConfidence) {
        skippedLowConfidence += 1;
        continue;
      }
      rows.push({
        dish_id: dish.dish_id,
        dish_name: dish.dish_name,
        ...sanitized.scores,
        confidence: sanitized.confidence,
      });
    }
  }

  return { rows, matchedArchetypes, skippedLowConfidence, sanityAdjusted };
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function buildUpsertSql(rows, source = "manual_llm_batch_v2") {
  if (!rows.length) return "-- No rows to upsert.\n";
  const lines = [
    "-- Generated by scripts/taste/import-archetype-responses.mjs",
    "BEGIN;",
  ];
  const chunkSize = rows.length > 5000 ? 1000 : 250;
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const values = chunk
      .map(
        (r) =>
          `(${sqlString(r.dish_id)}, ${r.sweet}, ${r.spicy}, ${r.sour}, ${r.salty}, ${r.rich}, ${r.aromatic}, ${r.confidence}, ${sqlString(source)}, now())`,
      )
      .join(",\n  ");
    lines.push(
      `INSERT INTO public.dish_taste_vectors (dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source, updated_at)\nVALUES\n  ${values}\nON CONFLICT (dish_id) DO UPDATE SET\n  sweet = excluded.sweet,\n  spicy = excluded.spicy,\n  sour = excluded.sour,\n  salty = excluded.salty,\n  rich = excluded.rich,\n  aromatic = excluded.aromatic,\n  confidence = excluded.confidence,\n  source = excluded.source,\n  updated_at = excluded.updated_at;`,
    );
  }
  lines.push("COMMIT;", "");
  return lines.join("\n\n");
}
