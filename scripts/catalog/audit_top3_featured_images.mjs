#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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

export function classifyImageStatus({
  url,
  rightsStatus,
  approved,
  httpStatus,
  duplicateCount = 1,
}) {
  const cleanUrl = typeof url === "string" ? url.trim() : "";
  if (!cleanUrl) return "missing_url";
  if (rightsStatus === "ai_illustrative" || /\/catalog\/dish-assets\//i.test(cleanUrl)) {
    return "ai_illustrative";
  }
  if (typeof httpStatus === "number" && (httpStatus < 200 || httpStatus >= 400)) {
    return "broken_4xx_5xx";
  }
  if (duplicateCount > 1 && approved === false) {
    return "duplicate_url";
  }
  if (/\.r2\.dev\/|media\.usehungry\.com\//i.test(cleanUrl)) {
    return approved === false ? "unapproved_r2" : "ok_r2";
  }
  return approved === false ? "unapproved_external" : "ok_official";
}

export function aggregateImageAudit(rows) {
  const byStatus = {};
  const byHub = {};
  const byCuisine = {};
  const byStall = {};
  const urlCounts = new Map();

  for (const row of rows) {
    const clean = typeof row.image_url === "string" ? row.image_url.trim() : "";
    if (clean) urlCounts.set(clean, (urlCounts.get(clean) ?? 0) + 1);
  }

  for (const row of rows) {
    const clean = typeof row.image_url === "string" ? row.image_url.trim() : "";
    const status =
      row.classified_status ??
      classifyImageStatus({
        url: clean,
        rightsStatus: row.media_rights_status,
        approved: row.media_approved_for_display,
        httpStatus: row.http_status,
        duplicateCount: clean ? (urlCounts.get(clean) ?? 1) : 1,
      });
    byStatus[status] = (byStatus[status] ?? 0) + 1;

    const hub = row.hub || row.planning_area || "unknown";
    byHub[hub] ??= { total: 0, ok: 0, broken: 0, missing: 0, ai: 0 };
    byHub[hub].total += 1;
    if (status === "ok_official" || status === "ok_r2") byHub[hub].ok += 1;
    else if (status === "broken_4xx_5xx") byHub[hub].broken += 1;
    else if (status === "missing_url") byHub[hub].missing += 1;
    else if (status === "ai_illustrative") byHub[hub].ai += 1;

    const cuisine =
      (Array.isArray(row.cuisine_tags) && row.cuisine_tags[0]) || row.food_category || "unknown";
    byCuisine[cuisine] ??= { total: 0, ok: 0, broken: 0, missing: 0, ai: 0 };
    byCuisine[cuisine].total += 1;
    if (status === "ok_official" || status === "ok_r2") byCuisine[cuisine].ok += 1;
    else if (status === "broken_4xx_5xx") byCuisine[cuisine].broken += 1;
    else if (status === "missing_url") byCuisine[cuisine].missing += 1;
    else if (status === "ai_illustrative") byCuisine[cuisine].ai += 1;

    const stall = row.venue_name || row.venue_id || "unknown";
    byStall[stall] ??= { total: 0, ok: 0, broken: 0, missing: 0, ai: 0 };
    byStall[stall].total += 1;
    if (status === "ok_official" || status === "ok_r2") byStall[stall].ok += 1;
    else if (status === "broken_4xx_5xx") byStall[stall].broken += 1;
    else if (status === "missing_url") byStall[stall].missing += 1;
    else if (status === "ai_illustrative") byStall[stall].ai += 1;
  }

  return {
    total: rows.length,
    byStatus,
    byHub,
    byCuisine,
    topProblemStalls: Object.entries(byStall)
      .map(([stall, stats]) => ({
        stall,
        ...stats,
        issues: stats.broken + stats.missing + stats.ai,
      }))
      .filter((entry) => entry.issues > 0)
      .sort((a, b) => b.issues - a.issues)
      .slice(0, 20),
  };
}

async function checkUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) return { http_status: null, content_type: null };
  const tryFetch = async (method, headers = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method,
        headers,
        redirect: "follow",
        signal: controller.signal,
      });
      return { http_status: res.status, content_type: res.headers.get("content-type") };
    } catch {
      return { http_status: 0, content_type: null };
    } finally {
      clearTimeout(timer);
    }
  };
  const head = await tryFetch("HEAD");
  if (head.http_status === 405 || head.http_status === 403 || head.http_status === 0) {
    return tryFetch("GET", { Range: "bytes=0-64" });
  }
  return head;
}

async function mapConcurrent(items, concurrency, fn) {
  const results = new Array(items.length);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (idx < items.length) {
        const current = idx++;
        results[current] = await fn(items[current], current);
      }
    }),
  );
  return results;
}

function queryLiveReadOnly() {
  const hubsSql = AUDIT_HUBS.map(
    (h, i) => `(${i}, '${h.name}', ${h.lat}::double precision, ${h.lng}::double precision)`,
  ).join(",\n");

  const sql = `BEGIN READ ONLY;
SET LOCAL statement_timeout = '45s';
with named as (
  select
    'named_dishes' as source_group,
    coalesce(b.planning_area, 'Singapore') as hub,
    d.id as dish_id,
    d.name as dish_name,
    v.id as venue_id,
    v.name as venue_name,
    d.food_category,
    v.cuisine_tags,
    d.image_url,
    d.media_approved_for_display,
    d.media_rights_status,
    d.hero_eligible,
    d.image_quality_score,
    (select count(*) from public.dish_images di where di.dish_id = d.id and di.media_approved_for_display = true)::int as approved_gallery_count
  from public.dishes d
  join public.venues v on v.id = d.venue_id
  left join public.buildings b on b.id = v.building_id
  where d.archived_at is null
    and not d.merchant_draft
    and (
      (v.name ilike '%WOK HEY%' and d.name ilike '%Egg Fried Rice%')
      or (v.name ilike '%Swensen%' and d.name ilike '%Spaghetti Carbonara%')
      or (v.name ilike '%Burger King%' and d.name ilike '%Long Chicken%')
      or (v.name ilike '%Pezzo%' and d.name ilike '%Cheesy Cheese%')
    )
  limit 40
),
hubs(idx, hub_name, lat, lng) as (values ${hubsSql}),
hub_sample as (
  select
    'hub_sample' as source_group,
    h.hub_name as hub,
    r.dish_id,
    r.dish_name,
    r.venue_id,
    r.venue_name,
    d.food_category,
    v.cuisine_tags,
    d.image_url,
    d.media_approved_for_display,
    d.media_rights_status,
    d.hero_eligible,
    d.image_quality_score,
    (select count(*) from public.dish_images di where di.dish_id = d.id and di.media_approved_for_display = true)::int as approved_gallery_count
  from hubs h
  cross join lateral public.get_top_picks_nearby_v1(h.lat, h.lng, 1000, 'dinner', '{}', null, '{}', 3, 50) r
  join public.dishes d on d.id = r.dish_id
  join public.venues v on v.id = r.venue_id
)
select json_build_object(
  'named', coalesce((select json_agg(row_to_json(named)) from named), '[]'::json),
  'hubs', coalesce((select json_agg(row_to_json(hub_sample)) from hub_sample), '[]'::json)
)::text;
ROLLBACK;`;

  const raw = execFileSync(
    "ssh",
    [
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=10",
      "-i",
      SSH_KEY,
      OCI_HOST,
      "docker exec -i hungry-prod-db psql -q -U postgres -d postgres -X -v ON_ERROR_STOP=1 -At",
    ],
    { input: sql, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 60_000 },
  ).trim();
  return JSON.parse(raw);
}

async function main() {
  const payload = queryLiveReadOnly();
  const allRows = [...(payload.named ?? []), ...(payload.hubs ?? [])];
  const uniqueUrls = Array.from(
    new Set(
      allRows
        .map((r) => (typeof r.image_url === "string" ? r.image_url.trim() : ""))
        .filter(Boolean),
    ),
  );
  const urlStatuses = new Map();
  await mapConcurrent(uniqueUrls, 12, async (url) => {
    urlStatuses.set(url, await checkUrl(url));
  });

  const enriched = allRows.map((row) => {
    const clean = typeof row.image_url === "string" ? row.image_url.trim() : "";
    const check = clean ? urlStatuses.get(clean) : { http_status: null, content_type: null };
    const classified_status = classifyImageStatus({
      url: clean,
      rightsStatus: row.media_rights_status,
      approved: row.media_approved_for_display,
      httpStatus: check?.http_status,
    });
    return { ...row, ...check, classified_status };
  });

  const namedRows = enriched.filter((r) => r.source_group === "named_dishes");
  const hubRows = enriched.filter((r) => r.source_group === "hub_sample");
  const summary = aggregateImageAudit(hubRows);

  const report = {
    generated_at: new Date().toISOString(),
    read_only_live: true,
    named_dishes_count: namedRows.length,
    named_dishes: namedRows,
    hub_sample_summary: summary,
  };

  fs.writeFileSync("data/eval/image_coverage_audit_20261231.json", JSON.stringify(report, null, 2));

  const md = [
    "# Top 3 & Featured Image Coverage Audit (Read-Only Live) · 2026-12-31",
    "",
    `- Sampled hub dishes: **${summary.total}** across Pioneer, Jurong Point, Tampines, Orchard, Ang Mo Kio`,
    `- Named dishes audited: **${namedRows.length}**`,
    "",
    "## 1. Named Dishes Status",
    "",
    "| Dish | Stall | Rights | Approved | HTTP | Classified | Gallery |",
    "|---|---|---|---:|---:|---|---:|",
    ...namedRows.map(
      (r) =>
        `| ${r.dish_name} | ${r.venue_name} | ${r.media_rights_status ?? "none"} | ${r.media_approved_for_display} | ${r.http_status ?? "—"} | ${r.classified_status} | ${r.approved_gallery_count} |`,
    ),
    "",
    "## 2. Hub Sample Coverage",
    "",
    "| Hub | Total | OK | Broken | Missing | AI |",
    "|---|---:|---:|---:|---:|---:|",
    ...Object.entries(summary.byHub).map(
      ([hub, s]) => `| ${hub} | ${s.total} | ${s.ok} | ${s.broken} | ${s.missing} | ${s.ai} |`,
    ),
    "",
    "## 3. Status Breakdown",
    "",
    ...Object.entries(summary.byStatus).map(([k, v]) => `- \`${k}\`: ${v}`),
    "",
  ].join("\n");

  fs.writeFileSync("data/eval/image_coverage_audit_20261231.md", md);
  console.log(JSON.stringify({ named: namedRows.length, summary }, null, 2));
}

if (
  process.argv[1] &&
  import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href
) {
  void main();
}
