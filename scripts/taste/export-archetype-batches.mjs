#!/usr/bin/env node
/**
 * Exports deduplicated canonical dish-archetype prompt batches for zero-API-key
 * web-chat scoring (Option B), prioritized in 5 exact tiers:
 *   Tier 1: Live Home feed top_dish_id picks in the area
 *   Tier 2: Photo-bearing Main Meals (hawker/restaurant/noodles/rice/burgers/etc.)
 *   Tier 3: Photo-bearing recognizable Snacks, Desserts & Drinks
 *   Tier 4: Main Meals without photos
 *   Tier 5: Remaining no-photo treats & unflavored custom cake designs
 *
 * Usage:
 *   npx tsx scripts/taste/export-archetype-batches.mjs --area "jurong west" --batch-size 80
 *
 * By default prompts carry only the normalized dish name. With --with-free-text,
 * archetypes whose dishes all belong to one known venue id are also exported in
 * per-venue batches with stall/description/category; every archetype still gets
 * a name-only item, and the import compares the two answers. Each manifest batch
 * has a `kind` ("names" or "venue"). Prompts use random opaque ids; the id
 * tables live in manifest.json.
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const { SYSTEM_PROMPT, normalizeDishArchetype } = await import(
  "../../supabase/functions/_shared/tasteTagging.ts"
);
const {
  REMOTE_PSQL_READ,
  REMOTE_PSQL_READ_GZIP,
  assertSafeArea,
  assignOpaqueIds,
  buildAreaClause,
  buildUntrustedWebChatPrompt,
  planIsolatedBatches,
  resolveVenueIsolation,
  sanitizeUntrustedText,
} = await import("./safety.mjs");

function parseArgs(argv) {
  const opts = {
    area: "jurong west",
    batchSize: 80,
    vm: process.env.HUNGRY_VM ?? "opc@129.146.6.204",
    vmKey: process.env.HUNGRY_VM_KEY ?? path.join(os.homedir(), ".ssh/matchday-c5-staging-oracle.key"),
    inputJson: null,
    withFreeText: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--area" && argv[i + 1]) opts.area = argv[++i];
    else if (arg === "--batch-size" && argv[i + 1]) opts.batchSize = Math.max(10, Math.min(200, Number(argv[++i]) || 80));
    else if (arg === "--input" && argv[i + 1]) opts.inputJson = argv[++i];
    else if (arg === "--with-free-text") opts.withFreeText = true;
  }
  opts.area = assertSafeArea(opts.area);
  return opts;
}

function slugifyArea(area) {
  const lower = area.toLowerCase().trim();
  if (lower === "all" || lower === "all-singapore" || lower === "singapore") return "all-singapore";
  return lower.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "area";
}

const TREAT_CATEGORY_RE =
  /\b(cake|tarts?|dessert|ice\s*cream|gelato|pastry|pastries|bread|bakery|coffee|tea|bubble\s*tea|drink|beverage|juice|smoothie|soft\s*drink|water|milk|chocolate|sauce|add-?on|condiment|snack|waffle|pancake)\b/i;

const CUSTOM_CAKE_DESIGN_RE =
  /\b(landscape\s*rectangle|portrait\s*rectangle|round\s*\d+r|square\s*\d+q|tiered\s*cake|per\s*box|mini\s*cakes|dinosaur|atrociraptor|dimetrodon|giga\s*vs|dragon|kung\s*fu\s*panda|brozone|business\s*casual|c\s*is\s*for|catchin\s*flights|freedom\s*riders|funk\s*it\s*up|genetic\s*showdown|vroom\s*vroom)\b/i;

function classifyTier(archetype, homeTopDishIds, isAllSingapore = false) {
  const hasHomeTop = isAllSingapore
    ? archetype.hasPhotoCount > 0 &&
      (archetype.dishes.length >= 10 || archetype.mustOrderCount > 0 || archetype.totalReviews > 0)
    : archetype.dishes.some((d) => homeTopDishIds.has(d.dish_id));
  const hasPhoto = archetype.hasPhotoCount > 0;
  const cat = archetype.foodCategory ?? "";
  const name = archetype.canonicalName ?? "";
  const isCustomCakeDesign = CUSTOM_CAKE_DESIGN_RE.test(name);
  const isTreat = TREAT_CATEGORY_RE.test(cat);

  if (hasHomeTop && !isCustomCakeDesign) return 1;
  if (hasPhoto && !isTreat && !isCustomCakeDesign) return 2;
  if (hasPhoto && !isCustomCakeDesign) return 3;
  if (!isTreat && !isCustomCakeDesign) return 4;
  return 5;
}

// SQL is sent over ssh stdin to a constant remote command; it is never part of the command string.
function runOracleJsonQuery(sql, { vm, vmKey }) {
  const raw = execFileSync(
    "ssh",
    ["-i", vmKey, "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", vm, REMOTE_PSQL_READ],
    { encoding: "utf8", input: sql, maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(raw.trim() || "[]");
}

function streamOracleJsonlQuery(sql, outJsonlPath, { vm, vmKey }) {
  const tmpGz = `${outJsonlPath}.gz`;
  const fd = fs.openSync(tmpGz, "w");
  try {
    const res = spawnSync(
      "ssh",
      ["-i", vmKey, "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", vm, REMOTE_PSQL_READ_GZIP],
      { input: sql, stdio: ["pipe", fd, "pipe"] },
    );
    if (res.status !== 0) {
      throw new Error(`Oracle stream query failed (exit ${res.status}): ${res.stderr?.toString()}`);
    }
  } finally {
    fs.closeSync(fd);
  }
  const gunzipped = zlib.gunzipSync(fs.readFileSync(tmpGz));
  fs.writeFileSync(outJsonlPath, gunzipped);
  fs.unlinkSync(tmpGz);
}

function fetchAreaDishesAndHomeTopFromOracle(opts, areaSlug) {
  const isAll = areaSlug === "all-singapore";
  const areaClause = buildAreaClause(opts.area, isAll);

  const dishesSql = `
    select row_to_json(t)::text
    from (
      select
        d.id as dish_id,
        d.venue_id as venue_id,
        d.name as dish_name,
        left(coalesce(d.description, ''), 160) as description,
        v.name as venue_name,
        coalesce(d.food_type, '') as food_type,
        d.price,
        (d.image_url is not null) as has_photo,
        coalesce(d.must_order, false) as must_order,
        coalesce(d.review_count, 0) as review_count
      from public.dishes d
      join public.venues v on v.id = d.venue_id
      left join public.buildings b on b.id = d.building_id
      left join public.dish_taste_vectors dtv on dtv.dish_id = d.id
      where d.archived_at is null
        and not d.merchant_draft
        and d.price > 0
        ${areaClause}
        and (
          dtv.dish_id is null
          or coalesce(dtv.confidence, 0) < 0.7
          or coalesce(dtv.source, 'default') in ('default', 'category_baseline')
        )
      order by (d.image_url is not null) desc, coalesce(d.must_order, false) desc, coalesce(d.review_count, 0) desc, d.id
    ) t;
  `;

  const tmpJsonl = path.join(os.tmpdir(), `hungry-taste-export-${areaSlug}-${Date.now()}.jsonl`);
  streamOracleJsonlQuery(dishesSql, tmpJsonl, opts);
  const rawLines = fs.readFileSync(tmpJsonl, "utf8").split("\n");
  fs.unlinkSync(tmpJsonl);
  const dishes = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    dishes.push(JSON.parse(trimmed));
  }

  let homeTopIds = [];
  if (!isAll) {
    const homeTopSql = `
      select coalesce(json_agg(distinct top_dish_id), '[]'::json)::text
      from public.get_discovery_feed_by_location('${opts.area}', null, null, 5000, 100)
      where top_dish_id is not null;
    `;
    homeTopIds = runOracleJsonQuery(homeTopSql, opts);
  }
  return { dishes, homeTopDishIds: new Set(homeTopIds) };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const areaSlug = slugifyArea(opts.area);
  const outDir = path.resolve("data/taste-backfill", areaSlug);
  const promptsDir = path.join(outDir, "prompts");
  const responsesDir = path.join(outDir, "responses");

  const { dishes, homeTopDishIds } = opts.inputJson
    ? { dishes: JSON.parse(fs.readFileSync(opts.inputJson, "utf8")), homeTopDishIds: new Set() }
    : fetchAreaDishesAndHomeTopFromOracle(opts, areaSlug);

  const groupMap = new Map();
  for (const d of dishes) {
    const norm = normalizeDishArchetype(d.dish_name, d.description, d.food_type || null);
    let group = groupMap.get(norm.archetypeKey);
    if (!group) {
      group = {
        archetypeKey: norm.archetypeKey,
        canonicalName: norm.canonicalName,
        foodCategory: d.food_type || undefined,
        freeText: null,
        isolatedVenueId: null,
        venueEntries: [],
        sampleDescription: d.description || undefined,
        hasPhotoCount: 0,
        mustOrderCount: 0,
        totalReviews: 0,
        dishes: [],
        tier: 5,
      };
      groupMap.set(norm.archetypeKey, group);
    }
    group.venueEntries.push({ venue_id: d.venue_id, venue_name: d.venue_name });
    if (d.has_photo) group.hasPhotoCount += 1;
    if (d.must_order) group.mustOrderCount += 1;
    group.totalReviews += Number(d.review_count) || 0;
    group.dishes.push({
      dish_id: d.dish_id,
      dish_name: d.dish_name,
      description: d.description,
      food_type: d.food_type,
      modifiers: norm.modifiers,
    });
  }

  const isAll = areaSlug === "all-singapore";
  for (const group of groupMap.values()) {
    group.tier = classifyTier(group, homeTopDishIds, isAll);
    // Free text is withheld unless every dish is from one known venue id (fails closed).
    const isolation = opts.withFreeText ? resolveVenueIsolation(group.venueEntries) : { isolated: false };
    if (isolation.isolated) {
      group.isolatedVenueId = isolation.venueId;
      group.freeText = {
        venue: isolation.venueName,
        description: sanitizeUntrustedText(group.sampleDescription, 100),
        category: sanitizeUntrustedText(group.foodCategory, 60),
      };
    }
    delete group.venueEntries;
    delete group.sampleDescription;
  }

  const archetypes = Array.from(groupMap.values()).sort(
    (a, b) =>
      a.tier - b.tier ||
      b.dishes.length - a.dishes.length ||
      b.mustOrderCount - a.mustOrderCount ||
      b.totalReviews - a.totalReviews ||
      a.archetypeKey.localeCompare(b.archetypeKey),
  );

  fs.mkdirSync(promptsDir, { recursive: true });
  fs.mkdirSync(responsesDir, { recursive: true });
  fs.writeFileSync(path.join(responsesDir, ".gitkeep"), "");

  for (const file of fs.readdirSync(promptsDir)) {
    if (file.endsWith(".md")) fs.unlinkSync(path.join(promptsDir, file));
  }

  // Every archetype gets a name-only item (the baseline). Free text goes only into
  // per-venue batches, which never contain another venue's items.
  const plan = [
    ...planIsolatedBatches(archetypes, opts.batchSize, () => null).map((b) => ({ ...b, kind: "names" })),
    ...planIsolatedBatches(
      archetypes.filter((a) => a.isolatedVenueId),
      opts.batchSize,
      (a) => a.isolatedVenueId,
    ).map((b) => ({ ...b, kind: "venue" })),
  ];
  const totalBatches = plan.length;
  const usedIds = new Set();
  const manifestBatches = [];
  plan.forEach((batch, i) => {
    const idItems = assignOpaqueIds(
      batch.items.map((a) => ({
        archetypeKey: a.archetypeKey,
        canonicalName: sanitizeUntrustedText(a.canonicalName, 80),
        ...(batch.kind === "venue" ? (a.freeText ?? {}) : {}),
      })),
      usedIds,
    );
    if (batch.kind === "names") for (const a of batch.items) a.batch = i + 1;
    manifestBatches.push({
      batch: i + 1,
      kind: batch.kind,
      venueId: batch.venueId,
      ids: Object.fromEntries(idItems.map(({ id, item }) => [id, item.archetypeKey])),
    });
    fs.writeFileSync(
      path.join(promptsDir, `batch-${String(i + 1).padStart(2, "0")}.md`),
      buildUntrustedWebChatPrompt({
        batchNumber: i + 1,
        totalBatches,
        systemPrompt: SYSTEM_PROMPT,
        idItems,
      }),
    );
  });

  const tierStats = [1, 2, 3, 4, 5].map((tier) => {
    const matching = archetypes.filter((a) => a.tier === tier);
    const dishCount = matching.reduce((sum, a) => sum + a.dishes.length, 0);
    const throughBatch = archetypes.reduce((max, a) => (a.tier <= tier ? Math.max(max, a.batch) : max), 0);
    return { tier, archetypes: matching.length, dishes: dishCount, throughBatch };
  });

  const manifestObj = {
    area: opts.area,
    exportedAt: new Date().toISOString(),
    totalDishes: dishes.length,
    totalArchetypes: archetypes.length,
    batchSize: opts.batchSize,
    totalBatches,
    tierStats,
    batches: manifestBatches,
    archetypes,
  };
  fs.writeFileSync(
    path.join(outDir, "manifest.json"),
    dishes.length > 20000 ? JSON.stringify(manifestObj) : JSON.stringify(manifestObj, null, 2),
  );

  const readme = [
    `# Taste Backfill Roadmap — ${opts.area} (Main-Meals-First, ${opts.batchSize}/batch)`,
    "",
    `- **Remaining dishes needing verified tags:** ${dishes.length}`,
    `- **Deduplicated canonical archetypes:** ${archetypes.length} (${totalBatches} batches of ${opts.batchSize})`,
    "",
    "| Priority Tier | Archetypes | Dishes Covered | Completed By Batch |",
    "| --- | ---: | ---: | --- |",
    `| Tier 1: Live Home Feed Picks | ${tierStats[0].archetypes} | ${tierStats[0].dishes} | \`batch-${String(tierStats[0].throughBatch).padStart(2, "0")}.md\` |`,
    `| Tier 2: Photo-Bearing Main Meals | ${tierStats[1].archetypes} | ${tierStats[1].dishes} | \`batch-${String(tierStats[1].throughBatch).padStart(2, "0")}.md\` |`,
    `| Tier 3: Photo-Bearing Snacks/Desserts/Drinks | ${tierStats[2].archetypes} | ${tierStats[2].dishes} | \`batch-${String(tierStats[2].throughBatch).padStart(2, "0")}.md\` |`,
    `| Tier 4: No-Photo Main Meals | ${tierStats[3].archetypes} | ${tierStats[3].dishes} | \`batch-${String(tierStats[3].throughBatch).padStart(2, "0")}.md\` |`,
    `| Tier 5: Custom Cakes & No-Photo Treats | ${tierStats[4].archetypes} | ${tierStats[4].dishes} | \`batch-${String(tierStats[4].throughBatch).padStart(2, "0")}.md\` |`,
    "",
    "Batches of kind `names` carry only dish names; with `--with-free-text`, extra `venue` batches carry one venue's text each. Ids in the prompts are random and map back to archetypes through `manifest.json`.",
    "",
    "## Exact Workflow",
    "1. Paste `prompts/batch-01.md` (then `batch-02.md`, ...) into Gemini / ChatGPT / Claude web chat.",
    "2. Save each JSON array reply into `responses/batch-01.json`, `responses/batch-02.json`, etc.",
    "3. Dry-run & apply to Oracle anytime:",
    "   ```bash",
    `   npx tsx scripts/taste/import-archetype-responses.mjs --area "${opts.area}" --dry-run`,
    `   npx tsx scripts/taste/import-archetype-responses.mjs --area "${opts.area}" --apply-oracle`,
    "   ```",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(outDir, "README.md"), readme);

  console.log(
    JSON.stringify(
      {
        area: opts.area,
        totalDishes: dishes.length,
        totalArchetypes: archetypes.length,
        batchSize: opts.batchSize,
        totalBatches,
        tierStats,
      },
      null,
      2,
    ),
  );
}

main();
