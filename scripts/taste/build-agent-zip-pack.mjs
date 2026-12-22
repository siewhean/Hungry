#!/usr/bin/env node
/**
 * Packages `data/taste-backfill/all-singapore/manifest.json` into a clean,
 * self-contained zip archive (`hungry-singapore-taste-evaluation-pack.zip`)
 * for an external taste-evaluation agent.
 *
 * Usage:
 *   npx tsx scripts/taste/build-agent-zip-pack.mjs
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const { SYSTEM_PROMPT } = await import("../../supabase/functions/_shared/tasteTagging.ts");

function buildInstructionsMarkdown(manifest) {
  const t = manifest.tierStats ?? [];
  const tierRow = (idx, label) => {
    const s = t[idx] ?? { archetypes: 0, dishes: 0, throughBatch: 0 };
    return `| ${label} | ${s.archetypes.toLocaleString()} | ${s.dishes.toLocaleString()} | \`batch-${String(s.throughBatch).padStart(3, "0")}.json\` |`;
  };

  return `# Hungry Singapore-Wide 6-Axis Dish Taste Evaluation Pack

## Your Mission
You are evaluating **${manifest.totalArchetypes.toLocaleString()}** unique Singapore dish archetypes (covering **${manifest.totalDishes.toLocaleString()}** active dishes across Singapore) on 6 taste axes for the Hungry food discovery app.

All dishes in \`batches/\` are **prioritized in 5 tiers** (already deduplicated by canonical dish archetype + category):

| Priority Tier | Archetypes | Dishes Covered | Completed By |
| --- | ---: | ---: | --- |
${tierRow(0, "Tier 1: High-Visibility Photo Dishes")}
${tierRow(1, "Tier 2: Photo-Bearing Main Meals")}
${tierRow(2, "Tier 3: Photo-Bearing Snacks, Desserts & Drinks")}
${tierRow(3, "Tier 4: No-Photo Main Meals")}
${tierRow(4, "Tier 5: Custom Cakes & No-Photo Treats")}

**Work strictly in batch order** starting from \`batches/batch-001.json\` through \`batches/batch-${String(manifest.totalBatches).padStart(3, "0")}.json\`.

---

## Input Format (\`batches/batch-XXX.json\`)
Each file in \`batches/\` is a JSON array of up to ${manifest.batchSize} archetype objects:
\`\`\`json
[
  {
    "k": "chicken biryani::biryani",
    "dish": "chicken biryani",
    "cat": "Biryani",
    "stall": "Al-Ameen Eating Corner",
    "desc": "Fragrant basmati rice cooked with spiced chicken and masala gravy",
    "count": 42,
    "tier": 1
  }
]
\`\`\`
- \`k\`: **Exact** canonical archetype key. You MUST copy \`k\` character-for-character into your output.
- \`dish\`, \`cat\`, \`stall\`, \`desc\`: Context to identify the Singapore dish accurately.
- \`count\`: How many dishes across Singapore map to this archetype.
- \`tier\`: Priority tier (1..5).

---

## Output Format (\`results/batch-XXX.json\`)
For every input file \`batches/batch-XXX.json\`, create a matching output file \`results/batch-XXX.json\` containing **ONLY a strict JSON array** with one object per input \`k\`:
\`\`\`json
[
  {"k":"chicken biryani::biryani","s":[1.5,4.5,1.0,6.5,7.0,9.0],"c":0.95}
]
\`\`\`
- \`k\`: Exact input \`k\` string (every input \`k\` must appear once, no omissions, no duplicates).
- \`s\`: Array of **exactly 6 numbers** in \`[0, 10]\` in **0.5 increments**, in exact order:
  \`[sweet, spicy, sour, salty, rich, aromatic]\`
- \`c\`: Confidence in \`[0, 1]\` (\`>= 0.70\` for recognizable dishes, \`< 0.70\` if the name is vague, unfamiliar, or a themed custom cake/generic bundle whose taste cannot be determined).

---

## Scoring Rubric & Singapore Culinary Rules

${SYSTEM_PROMPT.trim()}

---

## Critical Quality Rules (Strictly Enforced)
1. **Use real Singapore culinary knowledge** — do NOT use flat placeholder vectors like \`[5, 5, 5, 5, 5, 5]\` and do NOT write a crude keyword-only heuristic script that guesses scores blindly.
2. **Score by the actual dish, even if the stall/menu category is messy**:
   - e.g. \`Salted Vegetable Beancurd Soup\` or \`Cai Pu Beancurd\` miscategorized under \`Local Desserts\` is a **savory** soup/side (\`sweet <= 2.5\`, \`salty 5.5–7.0\`), NOT a dessert!
   - e.g. \`Garlic Bread\`, \`Butter Croissant\`, \`Shio Pan\`, \`Chicken Floss Bun\`, \`Mentaiko Roll\` under \`Bread & Pastries\` are savory/semi-savory, NOT sweet pastries.
3. **Dessert & drink guardrails**:
   - Sweet desserts & sweet drinks (cakes, ice cream, chendol, milk tea, juices) MUST keep \`spicy <= 0.5\` and \`sour <= 2.0\` unless explicitly spiced/citrus (e.g. ginger soup, mango pomelo, calamansi, passionfruit, yuzu, sour plum, lemon tea).
4. **Ambiguous / themed items**:
   - Character/photo-print cakes (e.g. \`kung fu panda round 21r\`, \`atrociraptors\`, \`c is for ceo\`) or generic combo/promo names (\`appetite box\`, \`couple set\`, \`special set a\`, \`4x drinks bundle\`) should receive \`c < 0.70\` (e.g. \`0.35–0.60\`) so low-confidence items are cleanly filtered.
5. **100% key fidelity**: Never alter, lowercase, trim, or rewrite \`k\`. Copy \`k\` verbatim from the input batch.

---

## Validation & Required Deliverable (\`hungry-singapore-taste-results.zip\`)
Before finishing, run the included zero-dependency validator from inside this extracted folder:
\`\`\`bash
python3 validate_results.py --input batches --output results --zip hungry-singapore-taste-results.zip
\`\`\`
- If you are delivering a **partial milestone** (e.g. Tier 1–3 only), pass \`--allow-partial\`:
  \`\`\`bash
  python3 validate_results.py --input batches --output results --zip hungry-singapore-taste-results.zip --allow-partial
  \`\`\`
- **Deliverable:** Return **\`hungry-singapore-taste-results.zip\`** (containing \`results/batch-*.json\` and \`validation_report.json\`).
`;
}

function buildValidatorPython() {
  return `#!/usr/bin/env python3
"""
Zero-dependency validator & packager for Hungry 6-axis taste evaluation results.

Usage:
  python3 validate_results.py --input batches --output results --zip hungry-singapore-taste-results.zip
"""
import argparse
import glob
import json
import os
import sys
import zipfile


def is_half_step(val: float) -> bool:
    return abs(val * 2 - round(val * 2)) < 1e-6


def validate_batch(batch_path: str, result_path: str):
    errors = []
    warnings = []

    with open(batch_path, "r", encoding="utf-8") as f:
        expected_items = json.load(f)
    expected_keys = [item["k"] for item in expected_items]
    expected_by_key = {item["k"]: item for item in expected_items}

    if not os.path.exists(result_path):
        return [f"Missing result file: {result_path}"], warnings, 0

    try:
        with open(result_path, "r", encoding="utf-8") as f:
            result_items = json.load(f)
    except Exception as exc:
        return [f"Invalid JSON in {result_path}: {exc}"], warnings, 0

    if not isinstance(result_items, list):
        return [f"{result_path}: root must be a JSON array"], warnings, 0

    seen_keys = set()
    for idx, entry in enumerate(result_items):
        if not isinstance(entry, dict):
            errors.append(f"{result_path}[{idx}]: entry must be an object")
            continue
        k = entry.get("k")
        if not isinstance(k, str) or k not in expected_by_key:
            errors.append(f"{result_path}[{idx}]: unknown or missing key k={k!r}")
            continue
        if k in seen_keys:
            errors.append(f"{result_path}[{idx}]: duplicate key k={k!r}")
            continue
        seen_keys.add(k)

        s = entry.get("s")
        if not isinstance(s, list) or len(s) != 6:
            errors.append(f"{result_path}[{idx}] ({k}): 's' must be a 6-element list")
            continue

        nums = []
        bad_axis = False
        for axis_idx, raw_val in enumerate(s):
            if isinstance(raw_val, bool) or not isinstance(raw_val, (int, float)):
                errors.append(f"{result_path}[{idx}] ({k}): axis[{axis_idx}] not numeric: {raw_val!r}")
                bad_axis = True
                break
            val = float(raw_val)
            if val < 0.0 or val > 10.0 or not is_half_step(val):
                errors.append(
                    f"{result_path}[{idx}] ({k}): axis[{axis_idx}]={val} must be in [0,10] in 0.5 steps"
                )
                bad_axis = True
                break
            nums.append(val)
        if bad_axis:
            continue

        if nums == [5.0, 5.0, 5.0, 5.0, 5.0, 5.0]:
            errors.append(f"{result_path}[{idx}] ({k}): flat placeholder [5,5,5,5,5,5] rejected")

        c = entry.get("c")
        if isinstance(c, bool) or not isinstance(c, (int, float)) or not (0.0 <= float(c) <= 1.0):
            errors.append(f"{result_path}[{idx}] ({k}): confidence 'c'={c!r} must be in [0,1]")

        cat = str(expected_by_key[k].get("cat", "")).lower()
        dish = str(expected_by_key[k].get("dish", "")).lower()
        is_sweet_cat = any(w in cat for w in ("cake", "ice cream", "bubble tea", "milk & chocolate"))
        if is_sweet_cat and nums[1] > 2.0 and not any(
            w in dish for w in ("ginger", "spicy", "chili", "chilli", "mala", "wasabi", "pepper", "curry")
        ):
            warnings.append(f"{result_path} ({k}): sweet category has high spicy={nums[1]}")

    missing = [k for k in expected_keys if k not in seen_keys]
    if missing:
        errors.append(
            f"{result_path}: missing {len(missing)} keys (first 3: {missing[:3]!r})"
        )

    return errors, warnings, len(seen_keys)


def main():
    parser = argparse.ArgumentParser(description="Validate and zip Hungry taste evaluation results.")
    parser.add_argument("--input", default="batches", help="Input batches directory")
    parser.add_argument("--output", default="results", help="Output results directory")
    parser.add_argument("--zip", default="hungry-singapore-taste-results.zip", help="Output zip path")
    parser.add_argument("--allow-partial", action="store_true", help="Allow incomplete batch coverage")
    args = parser.parse_args()

    batch_files = sorted(glob.glob(os.path.join(args.input, "batch-*.json")))
    if not batch_files:
        print(f"ERROR: No batch-*.json files found in {args.input}", file=sys.stderr)
        sys.exit(1)

    all_errors = []
    all_warnings = []
    completed_batches = []
    missing_batches = []
    total_scored = 0

    for bp in batch_files:
        name = os.path.basename(bp)
        rp = os.path.join(args.output, name)
        if not os.path.exists(rp):
            missing_batches.append(name)
            if not args.allow_partial:
                all_errors.append(f"Missing result file: {rp}")
            continue
        errs, warns, scored_count = validate_batch(bp, rp)
        all_errors.extend(errs)
        all_warnings.extend(warns)
        total_scored += scored_count
        if not errs:
            completed_batches.append(name)

    report = {
        "totalBatchesExpected": len(batch_files),
        "completedBatches": len(completed_batches),
        "missingBatchesCount": len(missing_batches),
        "totalArchetypesScored": total_scored,
        "errorsCount": len(all_errors),
        "warningsCount": len(all_warnings),
        "errors": all_errors[:50],
        "warnings": all_warnings[:50],
    }

    os.makedirs(args.output, exist_ok=True)
    report_path = os.path.join(args.output, "validation_report.json")
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print(json.dumps({k: v for k, v in report.items() if k not in ("errors", "warnings")}, indent=2))

    if all_errors:
        print("\\nValidation FAILED. First errors:", file=sys.stderr)
        for e in all_errors[:15]:
            print(f"  - {e}", file=sys.stderr)
        sys.exit(1)

    with zipfile.ZipFile(args.zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.write(report_path, arcname="validation_report.json")
        for name in completed_batches:
            zf.write(os.path.join(args.output, name), arcname=os.path.join("results", name))

    print(f"\\nValidation PASSED. Created {args.zip} ({os.path.getsize(args.zip):,} bytes)")


if __name__ == "__main__":
    main()
`;
}

function main() {
  const areaDir = path.resolve("data/taste-backfill/all-singapore");
  const manifestPath = path.join(areaDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(`Missing ${manifestPath}. Run export-archetype-batches.mjs --area all first.`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const packDir = path.join(areaDir, "agent-pack");
  const batchesDir = path.join(packDir, "batches");
  const resultsDir = path.join(packDir, "results");

  if (fs.existsSync(packDir)) fs.rmSync(packDir, { recursive: true, force: true });
  fs.mkdirSync(batchesDir, { recursive: true });
  fs.mkdirSync(resultsDir, { recursive: true });
  fs.writeFileSync(path.join(resultsDir, ".gitkeep"), "");

  const batchSize = manifest.batchSize || 100;
  const archetypes = manifest.archetypes ?? [];
  const totalBatches = Math.ceil(archetypes.length / batchSize);
  const batchSummaries = [];

  for (let i = 0; i < totalBatches; i += 1) {
    const slice = archetypes.slice(i * batchSize, (i + 1) * batchSize);
    const filename = `batch-${String(i + 1).padStart(3, "0")}.json`;
    const payload = slice.map((a) => {
      const obj = {
        k: a.archetypeKey,
        dish: a.canonicalName,
        count: a.dishes.length,
        tier: a.tier,
      };
      if (a.foodCategory) obj.cat = a.foodCategory;
      if (a.sampleVenue) obj.stall = a.sampleVenue;
      if (a.sampleDescription) {
        obj.desc = String(a.sampleDescription).replace(/\s+/g, " ").slice(0, 120);
      }
      return obj;
    });
    fs.writeFileSync(path.join(batchesDir, filename), JSON.stringify(payload, null, 2));
    batchSummaries.push({
      file: `batches/${filename}`,
      archetypes: slice.length,
      dishes: slice.reduce((sum, a) => sum + a.dishes.length, 0),
      tierMin: Math.min(...slice.map((a) => a.tier)),
      tierMax: Math.max(...slice.map((a) => a.tier)),
    });
  }

  fs.writeFileSync(
    path.join(packDir, "INSTRUCTIONS_FOR_TASTE_AGENT.md"),
    buildInstructionsMarkdown({ ...manifest, totalBatches, batchSize }),
  );
  fs.writeFileSync(
    path.join(packDir, "SUMMARY.json"),
    JSON.stringify(
      {
        area: "all-singapore",
        exportedAt: manifest.exportedAt,
        totalDishes: manifest.totalDishes,
        totalArchetypes: manifest.totalArchetypes,
        batchSize,
        totalBatches,
        tierStats: manifest.tierStats,
        batches: batchSummaries,
      },
      null,
      2,
    ),
  );
  const validatorPath = path.join(packDir, "validate_results.py");
  fs.writeFileSync(validatorPath, buildValidatorPython());
  fs.chmodSync(validatorPath, 0o755);

  const zipPath = path.join(areaDir, "hungry-singapore-taste-evaluation-pack.zip");
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  execFileSync("zip", ["-rq", zipPath, "."], { cwd: packDir });

  const stat = fs.statSync(zipPath);
  console.log(
    JSON.stringify(
      {
        zipPath,
        zipSizeBytes: stat.size,
        zipSizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)),
        totalDishes: manifest.totalDishes,
        totalArchetypes: manifest.totalArchetypes,
        totalBatches,
        tierStats: manifest.tierStats,
      },
      null,
      2,
    ),
  );
}

main();
