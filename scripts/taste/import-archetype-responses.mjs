#!/usr/bin/env node
/**
 * Parses web-chat JSON responses from `data/taste-backfill/<area>/responses/`,
 * expands canonical archetypes across all dishes with modifier deltas & sanity
 * guardrails, generates `upsert.sql`, and optionally applies it to live Oracle.
 *
 * Usage:
 *   npx tsx scripts/taste/import-archetype-responses.mjs --area "jurong west" --dry-run
 *   npx tsx scripts/taste/import-archetype-responses.mjs --area "jurong west" --apply-oracle
 *
 * Answers are keyed by the opaque ids in manifest.json. --allow-raw-keys also accepts
 * archetype keys (agent zip packs); a file may not mix raw keys with ids.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const {
  buildUpsertSql,
  expandScoredArchetypes,
  parseWebChatResponse,
} = await import("./batchCodec.ts");
const {
  REMOTE_PSQL_APPLY,
  REMOTE_PSQL_READ,
  assertSafeArea,
  batchNumberFromFileName,
  buildAreaClause,
  createResponseMapper,
  mergeBaselineAndFreeText,
} = await import("./safety.mjs");

function parseArgs(argv) {
  const opts = {
    area: "jurong west",
    minConfidence: 0.7,
    applyOracle: false,
    zipPath: null,
    allowRawKeys: false,
    vm: process.env.HUNGRY_VM ?? "opc@129.146.6.204",
    vmKey: process.env.HUNGRY_VM_KEY ?? path.join(os.homedir(), ".ssh/matchday-c5-staging-oracle.key"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--area" && argv[i + 1]) opts.area = argv[++i];
    else if (arg === "--min-confidence" && argv[i + 1]) opts.minConfidence = Number(argv[++i]) || 0.7;
    else if (arg === "--zip" && argv[i + 1]) opts.zipPath = argv[++i];
    else if (arg === "--allow-raw-keys") opts.allowRawKeys = true;
    else if (arg === "--apply-oracle") opts.applyOracle = true;
    else if (arg === "--dry-run") opts.applyOracle = false;
  }
  opts.area = assertSafeArea(opts.area);
  return opts;
}

function slugifyArea(area) {
  const lower = area.toLowerCase().trim();
  if (lower === "all" || lower === "all-singapore" || lower === "singapore") return "all-singapore";
  return lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "area";
}

function collectResponseFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectResponseFiles(full));
    else if (/\.(json|txt|md)$/i.test(entry.name) && entry.name !== "validation_report.json") {
      results.push(full);
    }
  }
  return results.sort();
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const areaSlug = slugifyArea(opts.area);
  const areaDir = path.resolve("data/taste-backfill", areaSlug);
  const manifestPath = path.join(areaDir, "manifest.json");
  let responsesDir = path.join(areaDir, "responses");
  let tmpExtractDir = null;

  if (!fs.existsSync(manifestPath)) {
    console.error(`Missing manifest at ${manifestPath}. Run export-archetype-batches.mjs first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!Array.isArray(manifest.batches) || manifest.batches.length === 0) {
    console.error("manifest.json has no per-batch id tables. Re-run export-archetype-batches.mjs.");
    process.exit(1);
  }
  if (opts.zipPath) {
    tmpExtractDir = path.join(os.tmpdir(), `hungry-taste-zip-${Date.now()}`);
    fs.mkdirSync(tmpExtractDir, { recursive: true });
    execFileSync("unzip", ["-oq", path.resolve(opts.zipPath), "-d", tmpExtractDir]);
    responsesDir = tmpExtractDir;
  }
  const files = collectResponseFiles(responsesDir);

  if (files.length === 0) {
    console.log(`No response files found in ${responsesDir}. Save batch-01.json there first.`);
    if (tmpExtractDir) fs.rmSync(tmpExtractDir, { recursive: true, force: true });
    return;
  }

  // Answers are keyed by random per-batch ids; map them back through the manifest and
  // reject unknown, wrong-batch and duplicate ids. Raw archetype keys need --allow-raw-keys.
  const mapper = createResponseMapper(manifest.batches, { allowRawKeys: opts.allowRawKeys });
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = parseWebChatResponse(raw);
    console.log(`Parsed ${parsed.length} answers from ${path.basename(filePath)}`);
    mapper.accept(parsed, batchNumberFromFileName(path.basename(filePath)));
  }
  if (tmpExtractDir) fs.rmSync(tmpExtractDir, { recursive: true, force: true });
  const { entries: answered, rejected } = mapper.finish();
  if (rejected.unknown || rejected.wrongBatch || rejected.duplicate || rejected.mixed) {
    console.warn(
      `Rejected answers: unknown id=${rejected.unknown}, id from another batch=${rejected.wrongBatch}, ` +
        `duplicate id=${rejected.duplicate} (duplicated ids are dropped entirely), ` +
        `in files mixing raw keys with ids=${rejected.mixed}.`,
    );
  }
  // Single-venue answers must be backed by a name-only answer and stay close to it.
  const { entries: allScored, refusedNoBaseline, flagged } = mergeBaselineAndFreeText(answered);
  if (refusedNoBaseline || flagged) {
    console.warn(
      `Free-text answers: ${refusedNoBaseline} refused (no name-only baseline), ` +
        `${flagged} flagged for deviating from the baseline (baseline kept).`,
    );
  }

  const { rows, matchedArchetypes, skippedLowConfidence, sanityAdjusted } =
    expandScoredArchetypes(manifest, allScored, opts.minConfidence);

  const sqlPath = path.join(areaDir, "upsert.sql");
  fs.writeFileSync(sqlPath, buildUpsertSql(rows));

  console.log(
    JSON.stringify(
      {
        filesParsed: files.length,
        matchedArchetypes,
        dishesReadyToUpsert: rows.length,
        skippedLowConfidence,
        sanityAdjusted,
        sqlPath,
        sampleRows: rows.slice(0, 5),
      },
      null,
      2,
    ),
  );

  if (!opts.applyOracle || rows.length === 0) {
    if (!opts.applyOracle) {
      console.log("Dry-run complete. Pass --apply-oracle to write these vectors to Oracle Postgres.");
    }
    return;
  }

  // Stream SQL over ssh stdin into constant remote commands: no remote temp file
  // and no SQL inside a shell string.
  const sshBase = ["-i", opts.vmKey, "-o", "BatchMode=yes", opts.vm];
  execFileSync("ssh", [...sshBase, REMOTE_PSQL_APPLY], {
    input: fs.readFileSync(sqlPath),
    stdio: ["pipe", "inherit", "inherit"],
  });
  const areaClause = buildAreaClause(opts.area, areaSlug === "all-singapore");
  const verifySql = `
    select count(*) as total_active,
           count(*) filter (where coalesce(dtv.confidence, 0) >= 0.7 and coalesce(dtv.source, 'default') <> 'default') as verified
    from public.dishes d
    join public.venues v on v.id = d.venue_id
    left join public.buildings b on b.id = d.building_id
    left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
    where d.archived_at is null and not d.merchant_draft and d.price > 0
      ${areaClause};
  `;
  const out = execFileSync("ssh", [...sshBase, REMOTE_PSQL_READ], {
    encoding: "utf8",
    input: verifySql,
  });
  console.log("Oracle apply result:\n" + out);
}

main();
