#!/usr/bin/env node
/**
 * Writes apply.sql, undo.sql and summary.json for importing a scored taste evaluation pack
 * into public.dish_taste_vectors with the scorer's values unchanged. It never connects to a
 * database; run the SQL yourself (see scripts/taste/README-scored-import.md).
 *
 *   node scripts/taste/import-scored-archetypes.mjs \
 *     --pack data/taste-backfill/all-singapore/hungry-singapore-taste-evaluation-pack \
 *     --manifest data/taste-backfill/all-singapore/manifest.json \
 *     --out /tmp/taste-import --label manual_llm_pack_20261223
 */
import fs from "node:fs";
import path from "node:path";

import {
  MAX_COPY_DISAGREEMENT,
  MIN_CONFIDENCE,
  assertSafeLabel,
  buildApplySql,
  buildScoredArchetypes,
  buildUndoSql,
  expandToDishes,
  groupResultFiles,
} from "./scored-import.mjs";

function parseArgs(argv) {
  const opts = { minConfidence: MIN_CONFIDENCE, maxCopyDisagreement: MAX_COPY_DISAGREEMENT };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--pack" && next) opts.pack = argv[++i];
    else if (arg === "--manifest" && next) opts.manifest = argv[++i];
    else if (arg === "--out" && next) opts.out = argv[++i];
    else if (arg === "--label" && next) opts.label = argv[++i];
    else if (arg === "--min-confidence" && next) opts.minConfidence = Number(argv[++i]);
    else if (arg === "--max-copy-disagreement" && next) opts.maxCopyDisagreement = Number(argv[++i]);
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  for (const required of ["pack", "manifest", "out", "label"]) {
    if (!opts[required]) throw new Error(`Missing --${required}`);
  }
  if (!Number.isFinite(opts.minConfidence) || !Number.isFinite(opts.maxCopyDisagreement)) {
    throw new Error("--min-confidence and --max-copy-disagreement must be numbers");
  }
  assertSafeLabel(opts.label);
  return opts;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const resultsDir = path.join(opts.pack, "results");
  const files = fs.readdirSync(resultsDir).map((name) => ({
    name,
    mtimeMs: fs.statSync(path.join(resultsDir, name)).mtimeMs,
  }));
  const { byBatch, ignored } = groupResultFiles(files);

  const allowedKeysByBatch = new Map();
  const batches = [];
  for (const [batch, list] of [...byBatch].sort((a, b) => a[0] - b[0])) {
    const batchFile = path.join(opts.pack, "batches", `batch-${String(batch).padStart(3, "0")}.json`);
    allowedKeysByBatch.set(batch, new Set(readJson(batchFile).map((item) => item.k)));
    batches.push({ batch, copies: list.map((f) => readJson(path.join(resultsDir, f.name))) });
  }

  const { scored, stats } = buildScoredArchetypes(batches, allowedKeysByBatch, opts);
  const manifest = readJson(opts.manifest);
  const { rows, conflicts } = expandToDishes(manifest.archetypes ?? [], scored);

  fs.mkdirSync(opts.out, { recursive: true });
  fs.writeFileSync(path.join(opts.out, "apply.sql"), buildApplySql(rows, opts.label, opts.minConfidence));
  fs.writeFileSync(path.join(opts.out, "undo.sql"), buildUndoSql(opts.label));
  const batchNumbers = batches.map((b) => b.batch);
  const summary = {
    label: opts.label,
    batchesWithResults: batchNumbers.length,
    firstBatch: batchNumbers[0],
    lastBatch: batchNumbers[batchNumbers.length - 1],
    missingBatches: Array.from({ length: manifest.totalBatches ?? 0 }, (_, i) => i + 1).filter(
      (n) => !byBatch.has(n),
    ).length,
    ignoredFiles: ignored,
    ...stats,
    archetypesScored: scored.size,
    dishesCandidate: rows.length,
    dishesInTwoArchetypes: conflicts,
  };
  fs.writeFileSync(path.join(opts.out, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

main();
