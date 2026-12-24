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
const {
  assignOpaqueIds,
  buildPromptCandidate,
  buildUntrustedBatchPrompt,
  parseModelItems,
  pickScored,
  planIsolatedBatches,
  toNameOnly,
} = await import("./safety.mjs");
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

/**
 * Makes sure every row carries its venue id (the RPC returns only the venue name).
 * Rows whose id cannot be found stay without one, which withholds their free text.
 */
async function attachVenueIds(client, rows) {
  const missing = rows.filter((row) => !row.venue_id);
  const ids = [...new Set(missing.map((row) => row.dish_id))];
  const venueByDish = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    // n-plus-one-ok: chunked .in() fetch, one call per 200 dishes
    const { data, error } = await client.from("dishes").select("id, venue_id").in("id", ids.slice(i, i + 200));
    if (error) {
      console.warn(`venue id lookup failed (${error.message}); free text will be withheld for those dishes.`);
      continue;
    }
    for (const row of data ?? []) venueByDish.set(row.id, row.venue_id);
  }
  for (const row of missing) row.venue_id = venueByDish.get(row.dish_id) ?? null;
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
  await attachVenueIds(client, rows);
  const groups = new Map();
  for (const dish of rows) {
    const norm = normalizeDishArchetype(dish.dish_name, dish.description, null);
    if (!groups.has(norm.archetypeKey)) {
      groups.set(norm.archetypeKey, {
        candidate: {
          archetypeKey: norm.archetypeKey,
          canonicalName: norm.canonicalName,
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
  let flaggedDeviations = 0;
  const usedIds = new Set();

  // Every archetype is scored from its normalized name alone (baseline, batched together).
  // Archetypes whose dishes all come from one known venue id are scored again with that
  // venue's free text in a call that contains only that venue; a large disagreement with
  // the baseline is flagged and the baseline score is kept.
  const candidates = unique.map((group, index) => ({ ...buildPromptCandidate(group), index }));
  const baselineScores = await scoreBatches(
    planIsolatedBatches(
      candidates.map((c) => ({ ...toNameOnly(c), index: c.index })),
      opts.batchSize,
    ),
    "name-only",
  );
  const freeTextScores = await scoreBatches(
    planIsolatedBatches(
      candidates.filter((c) => c.venueId),
      opts.batchSize,
    ),
    "single-venue",
  );

  async function scoreBatches(batches, label) {
    const scores = new Map();
    for (const [n, plannedBatch] of batches.entries()) {
      // Fresh random ids per call: the model never sees a real key and ids cannot be reused across calls.
      const idItems = assignOpaqueIds(plannedBatch.items, usedIds);
      const result = await generateJson(ai, {
        system: SYSTEM_PROMPT,
        user: buildUntrustedBatchPrompt(idItems),
        schema: BATCH_OUTPUT_SCHEMA,
        maxOutputTokens: 8000,
      });
      const { byId, rejected } = parseModelItems(
        result,
        idItems.map(({ id }) => id),
      );
      if (rejected.unexpected || rejected.duplicate || rejected.malformed) {
        console.warn(
          `${label} call ${n + 1}/${batches.length}: dropped model entries ` +
            `(unexpected=${rejected.unexpected}, duplicate=${rejected.duplicate}, malformed=${rejected.malformed}).`,
        );
      }
      for (const { id, item } of idItems) {
        const scored = byId.get(id);
        if (scored) scores.set(item.index, scored);
      }
      console.log(`${label} call ${n + 1}/${batches.length}: ${byId.size}/${idItems.length} scored`);
    }
    return scores;
  }

  for (const [index, group] of unique.entries()) {
    const { scored, flagged } = pickScored(baselineScores.get(index), freeTextScores.get(index));
    if (flagged) flaggedDeviations += 1;
    if (!scored) continue;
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
  if (flaggedDeviations > 0) {
    console.warn(
      `${flaggedDeviations} archetype(s) scored far from their name-only baseline when venue text was included; baseline kept.`,
    );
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
