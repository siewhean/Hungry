#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SSH_KEY =
  process.env.HUNGRY_OCI_SSH_KEY ||
  path.join(os.homedir(), ".ssh", "matchday-c5-staging-oracle.key");
const OCI_HOST = process.env.HUNGRY_OCI_HOST || "opc@129.146.6.204";

export const AUDIT_HUBS = [
  { name: "pioneer", lat: 1.3376, lng: 103.6973 },
  { name: "jurong_point", lat: 1.3396, lng: 103.7067 },
  { name: "tampines", lat: 1.3532, lng: 103.9403 },
  { name: "orchard", lat: 1.3005, lng: 103.839 },
  { name: "ang_mo_kio", lat: 1.3691, lng: 103.8454 },
];

export function aggregateDietaryQueue(rows) {
  const byHub = {};
  const byBrand = new Map();

  for (const row of rows) {
    const hub = row.hub || "unknown";
    if (!byHub[hub]) {
      byHub[hub] = {
        legacy_flag_candidates: 0,
        both_claims_verified: 0,
        missing_halal_claim: 0,
        missing_beef_free_claim: 0,
        missing_both_claims: 0,
      };
    }
    const bucket = byHub[hub];
    bucket.legacy_flag_candidates += 1;

    const hasHalal = Boolean(row.has_verified_halal_claim);
    const hasBeefFree = Boolean(row.has_verified_beef_free_claim);
    if (hasHalal && hasBeefFree) {
      bucket.both_claims_verified += 1;
      continue;
    }
    if (!hasHalal && !hasBeefFree) bucket.missing_both_claims += 1;
    else if (!hasHalal) bucket.missing_halal_claim += 1;
    else bucket.missing_beef_free_claim += 1;

    const brand = (row.venue_name || "Unknown").trim();
    const current = byBrand.get(brand) || {
      venue_name: brand,
      missing_dishes: 0,
      missing_halal_claim: 0,
      missing_beef_free_claim: 0,
      hubs: new Set(),
      sample_dishes: [],
    };
    current.missing_dishes += 1;
    if (!hasHalal) current.missing_halal_claim += 1;
    if (!hasBeefFree) current.missing_beef_free_claim += 1;
    current.hubs.add(hub);
    if (current.sample_dishes.length < 3 && row.dish_name) {
      if (!current.sample_dishes.includes(row.dish_name)) {
        current.sample_dishes.push(row.dish_name);
      }
    }
    byBrand.set(brand, current);
  }

  const topBrandsMissingClaims = [...byBrand.values()]
    .map((entry) => ({
      venue_name: entry.venue_name,
      missing_dishes: entry.missing_dishes,
      missing_halal_claim: entry.missing_halal_claim,
      missing_beef_free_claim: entry.missing_beef_free_claim,
      hubs: [...entry.hubs].sort(),
      sample_dishes: entry.sample_dishes,
    }))
    .sort((a, b) => b.missing_dishes - a.missing_dishes || a.venue_name.localeCompare(b.venue_name))
    .slice(0, 25);

  return {
    total_candidates: rows.length,
    by_hub: byHub,
    top_brands_missing_claims: topBrandsMissingClaims,
  };
}

export function aggregateImageRemediation(imageAudit) {
  const namedIssues = (imageAudit.named_dishes || []).filter(
    (d) => d.classified_status !== "ok_official" && d.classified_status !== "ok_r2",
  );
  const byStallStatus = new Map();
  for (const row of namedIssues) {
    const key = `${row.venue_name}::${row.classified_status}`;
    const entry = byStallStatus.get(key) || {
      venue_name: row.venue_name,
      status: row.classified_status,
      count: 0,
      sample_dishes: [],
    };
    entry.count += 1;
    if (entry.sample_dishes.length < 3 && !entry.sample_dishes.includes(row.dish_name)) {
      entry.sample_dishes.push(row.dish_name);
    }
    byStallStatus.set(key, entry);
  }
  return {
    hub_sample_total: imageAudit.hub_sample_summary?.total ?? 0,
    hub_by_status: imageAudit.hub_sample_summary?.byStatus ?? {},
    top_problem_stalls: (imageAudit.hub_sample_summary?.topProblemStalls ?? []).slice(0, 20),
    named_dish_issues_count: namedIssues.length,
    named_dish_issues_by_stall: [...byStallStatus.values()].sort(
      (a, b) => b.count - a.count || a.venue_name.localeCompare(b.venue_name),
    ),
  };
}

function queryLiveDietaryCandidates() {
  const hubValues = AUDIT_HUBS.map(
    (h) => `('${h.name}', ${h.lat}::double precision, ${h.lng}::double precision)`,
  ).join(",\n    ");
  const sql = `
BEGIN READ ONLY;
WITH hubs(hub, lat, lng) AS (
  VALUES
    ${hubValues}
),
raw AS (
  SELECT
    h.hub,
    v.name AS venue_name,
    d.id AS dish_id,
    d.name AS dish_name,
    d.dietary_evidence_source,
    EXISTS (
      SELECT 1 FROM public.dish_dietary_claims c
      WHERE c.dish_id = d.id AND c.requirement = 'halal' AND c.status = 'verified'
    ) AS has_verified_halal_claim,
    EXISTS (
      SELECT 1 FROM public.dish_dietary_claims c
      WHERE c.dish_id = d.id AND c.requirement = 'beef_free' AND c.status = 'verified'
    ) AS has_verified_beef_free_claim
  FROM hubs h
  JOIN public.venues v
    ON v.is_open IS DISTINCT FROM false
   AND v.location IS NOT NULL
   AND st_dwithin(v.location, st_setsrid(st_makepoint(h.lng, h.lat), 4326)::geography, 1000)
  JOIN public.dishes d
    ON d.venue_id = v.id
   AND not coalesce(d.availability_flags, '{}'::text[]) && ARRAY['sold_out', 'unavailable', 'hidden', 'deleted']::text[]
   AND d.is_standalone_meal = true
   AND EXISTS (
     SELECT 1
     FROM public.dish_dietary_flags ddf
     JOIN public.dietary_flags df ON df.id = ddf.dietary_flag_id
     WHERE ddf.dish_id = d.id AND df.slug::text = 'halal'
   )
   AND EXISTS (
     SELECT 1
     FROM public.dish_dietary_flags ddf
     JOIN public.dietary_flags df ON df.id = ddf.dietary_flag_id
     WHERE ddf.dish_id = d.id AND df.slug::text = 'beef_free'
   )
)
SELECT coalesce(json_agg(raw), '[]'::json) FROM raw;
ROLLBACK;
`;
  const rawOut = execFileSync(
    "ssh",
    [
      "-i",
      SSH_KEY,
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      OCI_HOST,
      "docker exec -i hungry-prod-db psql -U postgres -d postgres -X -At -v ON_ERROR_STOP=1",
    ],
    { input: sql, encoding: "utf8", maxBuffer: 25 * 1024 * 1024 },
  );
  const firstBracket = rawOut.indexOf("[");
  const lastBracket = rawOut.lastIndexOf("]");
  if (firstBracket === -1 || lastBracket < firstBracket) {
    throw new Error(
      `Expected JSON array from read-only dietary audit query; got: ${rawOut.slice(0, 200)}`,
    );
  }
  return JSON.parse(rawOut.slice(firstBracket, lastBracket + 1));
}

function renderMarkdown({ generatedAt, dietary, images }) {
  const lines = [
    `# Catalogue Evidence Remediation Queue (Read-Only) · ${generatedAt.slice(0, 10)}`,
    "",
    "- **Source:** `hungry-prod-db` (`BEGIN READ ONLY; ... ROLLBACK;`) + `data/eval/image_coverage_audit_20261231.json`",
    "- **Live DB writes:** `0` (ops review queue only)",
    "",
    "## 1. `halal` + `beef_free` Dietary Claims Gap (1 km around 5 Hubs)",
    "",
    `- Total active standalone-meal dishes carrying legacy \`{halal,beef_free}\` flags within 1 km: **${dietary.total_candidates}**`,
    "",
    "| Hub | Legacy Flag Candidates | Both Claims Verified | Missing Halal | Missing Beef-Free | Missing Both |",
    "|---|---:|---:|---:|---:|---:|",
  ];
  for (const [hub, s] of Object.entries(dietary.by_hub)) {
    lines.push(
      `| ${hub} | ${s.legacy_flag_candidates} | ${s.both_claims_verified} | ${s.missing_halal_claim} | ${s.missing_beef_free_claim} | ${s.missing_both_claims} |`,
    );
  }
  lines.push(
    "",
    "### Top Brands to Verify First (MUIS Cert + Beef-Free Ingredient Evidence)",
    "",
    "| Brand / Stall | Missing Dishes | Missing Halal | Missing Beef-Free | Hubs | Sample Dishes |",
    "|---|---:|---:|---:|---|---|",
  );
  for (const b of dietary.top_brands_missing_claims.slice(0, 15)) {
    lines.push(
      `| ${b.venue_name} | ${b.missing_dishes} | ${b.missing_halal_claim} | ${b.missing_beef_free_claim} | ${b.hubs.join(", ")} | ${b.sample_dishes.join("; ")} |`,
    );
  }
  lines.push(
    "",
    "## 2. Image Coverage Remediation Queue",
    "",
    `- Hub sample audited: **${images.hub_sample_total}** dishes`,
    `- Named dish issues (non-OK): **${images.named_dish_issues_count}**`,
    "",
    "| Status | Count |",
    "|---|---:|",
  );
  for (const [status, count] of Object.entries(images.hub_by_status)) {
    lines.push(`| \`${status}\` | ${count} |`);
  }
  if (images.named_dish_issues_by_stall.length > 0) {
    lines.push(
      "",
      "### Named Dish Issues by Stall",
      "",
      "| Stall | Status | Count | Sample Dishes |",
      "|---|---|---:|---|",
    );
    for (const row of images.named_dish_issues_by_stall) {
      lines.push(
        `| ${row.venue_name} | \`${row.status}\` | ${row.count} | ${row.sample_dishes.join("; ")} |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

export function main() {
  const repoRoot = process.cwd();
  const imageAuditPath = path.join(repoRoot, "data/eval/image_coverage_audit_20261231.json");
  const imageAudit = JSON.parse(fs.readFileSync(imageAuditPath, "utf8"));
  const rows = queryLiveDietaryCandidates();
  const generatedAt = new Date().toISOString();
  const dietary = aggregateDietaryQueue(rows);
  const images = aggregateImageRemediation(imageAudit);
  const payload = {
    generated_at: generatedAt,
    read_only_live: true,
    live_db_writes: 0,
    dietary_halal_beef_free: dietary,
    image_remediation: images,
  };
  const outJson = path.join(repoRoot, "data/eval/catalogue_remediation_queue_20261231.json");
  const outMd = path.join(repoRoot, "data/eval/catalogue_remediation_queue_20261231.md");
  fs.writeFileSync(outJson, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  fs.writeFileSync(outMd, renderMarkdown({ generatedAt, dietary, images }), "utf8");
  console.log(
    JSON.stringify({
      outJson,
      outMd,
      total_candidates: dietary.total_candidates,
      by_hub: dietary.by_hub,
      top_brands_count: dietary.top_brands_missing_claims.length,
      named_dish_issues_count: images.named_dish_issues_count,
    }),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  main();
}
