/**
 * Run with Node 22 before and after deploying the search migration to approved QA staging.
 * HUNGRY_WAVE2_SEARCH_URL, HUNGRY_WAVE2_SEARCH_ANON_KEY and HUNGRY_WAVE2_SEARCH_ACCESS_TOKEN
 * come from the approved staging configuration and QA session. Supply an explicit target.
 *
 * node --import tsx scripts/db/benchmark-wave-2-search.ts --baseline > search-baseline.json
 * node --import tsx scripts/db/benchmark-wave-2-search.ts --compare search-baseline.json
 */
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";

import { parseSearchQuery } from "../../src/features/search/queryParser";
import {
  applySingaporeSearchScope,
  parseSingaporeSearchScope,
} from "../../src/features/search/singaporeSearchScope";

const testCases = [
  ["dishes", "chicken rice", "text"],
  ["dishes", "laksa", "text"],
  ["dishes", "nasi lemak", "text"],
  ["dishes", "fish soup", "text"],
  ["dishes", "wonton mee", "text"],
  ["dishes", "roti prata", "text"],
  ["dishes", "bak chor mee", "text"],
  ["dishes", "kaya toast", "text"],
  ["stalls", "Boon Lay", "area"],
  ["stalls", "Jurong West", "area"],
  ["stalls", "pioneer mrt", "area"],
  ["stalls", "Tampines MRT Station", "area"],
  ["stalls", "Bugis MRT", "area"],
  ["stalls", "Chinatown", "area"],
  ["dishes", "laksa near Pioneer", "area"],
  ["dishes", "chicken rice near Boon Lay MRT", "area"],
  ["dishes", "fish soup in Jurong East", "area"],
  ["stalls", "#01-01", "unit"],
  ["stalls", "#1–05", "unit"],
  ["stalls", "#02-01", "unit"],
  ["stalls", "Jurong West #01-01", "unit"],
  ["stalls", "#99-999Z", "empty"],
  ["dishes", "halal chicken rice", "halal"],
  ["dishes", "halal laksa near Pioneer MRT", "halal"],
  ["dishes", "zzqxvxnonexistent", "empty"],
] as const;

const url = process.env.HUNGRY_WAVE2_SEARCH_URL;
const anonKey = process.env.HUNGRY_WAVE2_SEARCH_ANON_KEY;
const accessToken = process.env.HUNGRY_WAVE2_SEARCH_ACCESS_TOKEN;
if (!url || !anonKey || !accessToken)
  throw new Error("Set the three explicit staging search environment variables.");

const before = process.argv[2] === "--baseline";
if (!before && (process.argv[2] !== "--compare" || !process.argv[3])) {
  throw new Error("Use --baseline or --compare <baseline.json>.");
}

type Card = {
  id: string;
  name: string;
  unit_number?: string;
  dietary_flags?: string[];
  distance_meters?: number;
};

type Reading = { query: string; group: string; elapsedMs: number; count: number; checks: string[] };

function normalizeUnit(value: string | undefined) {
  const match = /^#?\s*(\d+)\s*[-–]\s*(\d+)([a-z]?)$/i.exec(value?.trim() ?? "");
  return match ? `${Number(match[1])}-${Number(match[2])}${match[3].toLowerCase()}` : null;
}

async function measure(): Promise<Reading[]> {
  const readings: Reading[] = [];
  for (const [mode, query, group] of testCases) {
    const parsed = parseSearchQuery(query);
    const scope = parseSingaporeSearchScope(parsed.text);
    const national = group === "unit" && !scope.location;
    const original = {
      query: before ? parsed.text : scope.terms,
      coordinate: { latitude: 1.3521, longitude: 103.8198 },
    };
    const request = before ? original : applySingaporeSearchScope(original, scope, national);
    const started = performance.now();
    const rpc = mode === "dishes" ? "catalog_raw_dishes_page" : "catalog_raw_venues_page";
    const response = await fetch(`${url!.replace(/\/$/, "")}/rest/v1/rpc/${rpc}`, {
      method: "POST",
      headers: {
        apikey: anonKey!,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_query: request.query || null,
        p_lat: request.coordinate?.latitude ?? null,
        p_lng: request.coordinate?.longitude ?? null,
        p_radius_meters: ("radiusMeters" in request ? request.radiusMeters : undefined) ?? null,
        p_dietary_flags: parsed.dietary,
        p_max_price: parsed.maxPrice ?? null,
        p_sort: request.query ? "relevance" : "nearby",
        p_limit: 10,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const elapsedMs = Math.round(performance.now() - started);
    if (!response.ok)
      throw new Error(`${rpc}: HTTP ${response.status} for ${JSON.stringify(query)}`);
    const page = (await response.json()) as { items: Card[]; halal_unconfirmed_count?: number };
    const checks: string[] = [];
    if (group === "empty" && page.items.length) checks.push("Expected no matches.");
    if (!["empty", "halal"].includes(group) && !page.items.length)
      checks.push("Expected a match in the QA catalogue.");
    if (
      !before &&
      scope.location &&
      page.items.some(
        (item) =>
          item.distance_meters == null || item.distance_meters > scope.location.radiusMeters,
      )
    )
      checks.push("A match lies outside the requested radius.");
    if (
      !before &&
      mode === "stalls" &&
      scope.unitNumber &&
      page.items.some((item) => normalizeUnit(item.unit_number) !== normalizeUnit(scope.unitNumber))
    )
      checks.push("A stall has a different unit.");
    if (!before && group === "halal" && !Number.isInteger(page.halal_unconfirmed_count)) {
      checks.push("Missing scoped Halal count.");
    }
    readings.push({ query, group, elapsedMs, count: page.items.length, checks });
  }
  return readings;
}

function percentile(values: number[], p: number) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

async function main() {
  const readings = await measure();
  if (before) {
    console.log(JSON.stringify({ readings }, null, 2));
    return;
  }
  const baseline = JSON.parse(readFileSync(process.argv[3], "utf8")) as { readings: Reading[] };
  if (
    baseline.readings.length !== readings.length ||
    readings.some((reading, index) => reading.query !== baseline.readings[index].query)
  )
    throw new Error("Baseline does not match the current 25-query suite.");

  const timings = ["text", "area", "unit", "halal", "empty"].map((group) => {
    const old = baseline.readings
      .filter((reading) => reading.group === group)
      .map((reading) => reading.elapsedMs);
    const current = readings
      .filter((reading) => reading.group === group)
      .map((reading) => reading.elapsedMs);
    return {
      group,
      baselineP50Ms: percentile(old, 0.5),
      currentP50Ms: percentile(current, 0.5),
      baselineP95Ms: percentile(old, 0.95),
      currentP95Ms: percentile(current, 0.95),
    };
  });
  console.log(JSON.stringify({ timings, readings }, null, 2));
  if (readings.some((reading) => reading.checks.length)) process.exitCode = 1;
}

void main();
