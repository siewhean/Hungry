#!/usr/bin/env node
/**
 * Parses web-chat JSON responses from `data/taste-backfill/<area>/responses/`,
 * expands canonical archetypes across all dishes with modifier deltas & sanity
 * guardrails, generates `upsert.sql`, and optionally applies it to live Oracle.
 *
 * Usage:
 *   npx tsx scripts/taste/import-archetype-responses.mjs --area "jurong west" --dry-run
 *   npx tsx scripts/taste/import-archetype-responses.mjs --area "jurong west" --apply-oracle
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

function parseArgs(argv) {
  const opts = {
    area: "jurong west",
    minConfidence: 0.7,
    applyOracle: false,
    zipPath: null,
    vm: process.env.HUNGRY_VM ?? "opc@129.146.6.204",
    vmKey: process.env.HUNGRY_VM_KEY ?? path.join(os.homedir(), ".ssh/matchday-c5-staging-oracle.key"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--area" && argv[i + 1]) opts.area = argv[++i];
    else if (arg === "--min-confidence" && argv[i + 1]) opts.minConfidence = Number(argv[++i]) || 0.7;
    else if (arg === "--zip" && argv[i + 1]) opts.zipPath = argv[++i];
    else if (arg === "--apply-oracle") opts.applyOracle = true;
    else if (arg === "--dry-run") opts.applyOracle = false;
  }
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

  const allScored = [];
  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = parseWebChatResponse(raw);
    console.log(`Parsed ${parsed.length} archetypes from ${path.basename(filePath)}`);
    allScored.push(...parsed);
  }
  if (tmpExtractDir) fs.rmSync(tmpExtractDir, { recursive: true, force: true });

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

  const remoteDir = "/tmp/rec-v3-taste-import";
  execFileSync("ssh", ["-i", opts.vmKey, "-o", "BatchMode=yes", opts.vm, `mkdir -p ${remoteDir}`]);
  execFileSync("scp", ["-q", "-i", opts.vmKey, sqlPath, `${opts.vm}:${remoteDir}/upsert.sql`]);
  const escapedArea = opts.area.toLowerCase().replace(/'/g, "''");
  const areaClause =
    areaSlug === "all-singapore"
      ? ""
      : `and lower(coalesce(v.planning_area, b.planning_area, '')) = '${escapedArea}'`;
  const out = execFileSync(
    "ssh",
    [
      "-i",
      opts.vmKey,
      "-o",
      "BatchMode=yes",
      opts.vm,
      `set -e
       docker cp ${remoteDir}/upsert.sql hungry-prod-db:/tmp/taste-upsert.sql
       docker exec hungry-prod-db psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 -f /tmp/taste-upsert.sql
       docker exec hungry-prod-db psql -U postgres -d postgres -XAtc "
         select count(*) as total_active,
                count(*) filter (where coalesce(dtv.confidence, 0) >= 0.7 and coalesce(dtv.source, 'default') <> 'default') as verified
         from public.dishes d
         join public.venues v on v.id = d.venue_id
         left join public.buildings b on b.id = d.building_id
         left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
         where d.archived_at is null and not d.merchant_draft and d.price > 0
           ${areaClause};
       "
       docker exec hungry-prod-db rm -f /tmp/taste-upsert.sql
       rm -rf ${remoteDir}`,
    ],
    { encoding: "utf8" },
  );
  console.log("Oracle apply result:\n" + out);
}

main();
