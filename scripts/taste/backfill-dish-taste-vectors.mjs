#!/usr/bin/env node
/**
 * Canonical-archetype batched 6-axis dish taste backfill CLI.
 *
 * Safe by default: runs in --dry-run mode unless --write is explicitly passed.
 * Usage:
 *   GEMINI_API_KEY=... node scripts/taste/backfill-dish-taste-vectors.mjs \
 *     --areas "Jurong West" --limit 500 --batch-size 25 --dry-run
 */
import { createClient } from "@supabase/supabase-js";

const {
  TASTE_AXES,
  SYSTEM_PROMPT,
  BATCH_OUTPUT_SCHEMA,
  normalizeDishArchetype,
  applyDishModifierDeltas,
  validateAndSanitizeTasteTag,
} = await import("../../supabase/functions/_shared/tasteTagging.ts");
const { assignOpaqueIds, buildPromptCandidate, buildUntrustedBatchPrompt, parseModelItems } = await import(
  "./safety.mjs"
);
const { generateJson, resolveAi } = await import("../../supabase/functions/_shared/aiProvider.ts");

function parseArgs(argv) {
  const opts = {
    areas: ["Jurong West"],
    limit: 200,
    batchSize: 25,
    write: false,
    skipEvalGate: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--areas" && argv[i + 1]) {
      opts.areas = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--limit" && argv[i + 1]) {
      opts.limit = Math.max(1, Math.min(2000, Number(argv[++i]) || 200));
    } else if (arg === "--batch-size" && argv[i + 1]) {
      opts.batchSize = Math.max(5, Math.min(40, Number(argv[++i]) || 25));
    } else if (arg === "--write") {
      opts.write = true;
    } else if (arg === "--dry-run") {
      opts.write = false;
    } else if (arg === "--skip-eval-gate") {
      opts.skipEvalGate = true;
    }
  }
  return opts;
}

function clamp(value, min, max) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, parsed));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const ai = resolveAi((name) => process.env[name]);
  if (ai.problem) {
    console.error(`AI provider not ready (${ai.problem}). Export GEMINI_API_KEY or ANTHROPIC_API_KEY.`);
    process.exit(1);
  }
  const supabaseUrl = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !serviceKey) {
    console.error("Set SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }
  if (opts.write && !opts.skipEvalGate) {
    console.log(
      "Reminder: ensure `npx tsx scripts/taste-answer-key-eval.mjs --batched` passed MAE <= 1.0 before writing.",
    );
  }

  const source = ai.provider === "anthropic" ? "claude_tagging_v2" : "gemini_tagging_v2";
  const client = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: dishes, error } = await client.rpc("dishes_needing_taste_tags", {
    p_limit: opts.limit,
    p_source: source,
    p_planning_areas: opts.areas.length ? opts.areas : null,
  });
  if (error) {
    console.error("dishes_needing_taste_tags failed:", error.message);
    process.exit(1);
  }

  const rows = dishes ?? [];
  const groups = new Map();
  for (const dish of rows) {
    const norm = normalizeDishArchetype(dish.dish_name, dish.description, null);
    if (!groups.has(norm.archetypeKey)) {
      groups.set(norm.archetypeKey, {
        candidate: {
          archetypeKey: norm.archetypeKey,
          canonicalName: norm.canonicalName,
          sampleVenue: dish.venue_name,
          description: dish.description,
          tasteTags: dish.taste_tags ?? [],
          price: Number(dish.price) || null,
        },
        entries: [],
      });
    }
    groups.get(norm.archetypeKey).entries.push({ dish, modifiers: norm.modifiers });
  }

  const unique = Array.from(groups.values());
  console.log(
    `Fetched ${rows.length} dishes (areas=${opts.areas.join(",")}) -> ${unique.length} canonical archetypes ` +
      `(${(rows.length / Math.max(unique.length, 1)).toFixed(1)}x compression). Mode=${opts.write ? "WRITE" : "DRY-RUN"}`,
  );

  const vectorUpserts = [];
  let sanityAdjusted = 0;

  for (let i = 0; i < unique.length; i += opts.batchSize) {
    const batchGroups = unique.slice(i, i + opts.batchSize);
    // The model only ever sees opaque ids, so its answer cannot name a real archetype key.
    const batch = assignOpaqueIds(batchGroups.map(buildPromptCandidate));
    const result = await generateJson(ai, {
      system: SYSTEM_PROMPT,
      user: buildUntrustedBatchPrompt(batch),
      schema: BATCH_OUTPUT_SCHEMA,
      maxOutputTokens: 8000,
    });
    const { byId, rejected } = parseModelItems(
      result,
      batch.map(({ id }) => id),
    );
    if (rejected.unexpected || rejected.duplicate || rejected.malformed) {
      console.warn(
        `Batch ${Math.floor(i / opts.batchSize) + 1}: dropped model entries ` +
          `(unexpected=${rejected.unexpected}, duplicate=${rejected.duplicate}, malformed=${rejected.malformed}).`,
      );
    }

    for (const [index, { id }] of batch.entries()) {
      const group = batchGroups[index];
      const scored = byId.get(id);
      if (!group || !scored) continue;
      const baseScores = Object.fromEntries(
        TASTE_AXES.map((axis) => [axis, clamp(scored[axis], 0, 10)]),
      );
      const conf = clamp(scored.confidence, 0, 1);
      for (const { dish, modifiers } of group.entries) {
        const modScores = applyDishModifierDeltas(baseScores, modifiers);
        const sanitized = validateAndSanitizeTasteTag(
          { name: dish.dish_name, description: dish.description },
          modScores,
          conf,
        );
        if (sanitized.adjusted) sanityAdjusted += 1;
        if (sanitized.confidence >= 0.7) {
          vectorUpserts.push({
            dish_id: dish.dish_id,
            ...sanitized.scores,
            confidence: sanitized.confidence,
            source,
            updated_at: new Date().toISOString(),
          });
        }
      }
    }
    console.log(`Batch ${Math.floor(i / opts.batchSize) + 1}: accumulated ${vectorUpserts.length} verified vectors`);
  }

  console.log(`Ready: ${vectorUpserts.length} verified vectors (${sanityAdjusted} sanity-adjusted).`);
  if (!opts.write) {
    console.log("Dry-run sample (first 5):", JSON.stringify(vectorUpserts.slice(0, 5), null, 2));
    return;
  }

  for (let i = 0; i < vectorUpserts.length; i += 200) {
    const chunk = vectorUpserts.slice(i, i + 200);
    const { error: upsertErr } = await client
      .from("dish_taste_vectors")
      .upsert(chunk, { onConflict: "dish_id" });
    if (upsertErr) {
      console.error("Upsert failed:", upsertErr.message);
      process.exit(1);
    }
  }
  console.log(`Wrote ${vectorUpserts.length} verified dish_taste_vectors rows.`);
}

await main();
