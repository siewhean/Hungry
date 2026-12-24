// Compares the tag-dishes prompt against sh's hand-scored answer key.
// Usage: GEMINI_API_KEY=... npx tsx scripts/taste-answer-key-eval.mjs [data/taste-answer-key.xlsx]
// To try another model, set AI_MODEL (and AI_PROVIDER=anthropic with ANTHROPIC_API_KEY for Claude;
// add ANTHROPIC_WORKSPACE_ID if that key is not tied to a Console workspace).
import ExcelJS from "exceljs";
// Dynamic import: tsx loads this .ts module as CommonJS, which static named imports can't read.
const {
  BATCH_OUTPUT_SCHEMA,
  OUTPUT_SCHEMA,
  SYSTEM_PROMPT,
  TASTE_AXES,
  buildBatchTaggingPrompt,
  normalizeDishArchetype,
  validateAndSanitizeTasteTag,
} = await import("../supabase/functions/_shared/tasteTagging.ts");
const { generateJson, resolveAi } = await import("../supabase/functions/_shared/aiProvider.ts");

const TOLERANCE = 1.5;
// These dishes are the worked examples inside SYSTEM_PROMPT, so they are reported apart.
const PROMPT_EXAMPLES = new Set(["hainanese chicken rice", "laksa", "chendol", "assam fish"]);

async function readAnswerKey(filePath) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(filePath);
  const sheet = workbook.getWorksheet("Answer key") ?? workbook.worksheets[0];
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const dish = String(row.getCell(1).value ?? "").trim();
    const description = String(row.getCell(2).value ?? "").trim();
    const scores = TASTE_AXES.map((_, index) => {
      const value = row.getCell(3 + index).value;
      return value === null || value === "" ? null : Number(value);
    });
    if (!dish || scores.some((score) => score === null || !Number.isFinite(score))) return;
    rows.push({ dish, description, scores });
  });
  return rows;
}

async function scoreDish(ai, { dish, description }) {
  const lines = [`Dish: ${dish}`];
  if (description) lines.push(`Description: ${description}`);
  const result = await generateJson(ai, {
    system: SYSTEM_PROMPT,
    user: lines.join("\n"),
    schema: OUTPUT_SCHEMA,
    maxOutputTokens: 4000,
  });
  if (!result) throw new Error("stopped before finishing");
  return result;
}

function summarise(label, results) {
  if (results.length === 0) return;
  const agreeing = results.filter((result) => result.diffs.every((diff) => diff <= TOLERANCE));
  console.log(
    `\n${label}: ${agreeing.length}/${results.length} dishes within ${TOLERANCE} on every axis ` +
      `(${Math.round((agreeing.length / results.length) * 100)}%)`,
  );
  const perAxis = TASTE_AXES.map((axis, index) => {
    const mean = results.reduce((sum, result) => sum + result.diffs[index], 0) / results.length;
    const within = results.filter((result) => result.diffs[index] <= TOLERANCE).length;
    return `${axis} avg off ${mean.toFixed(1)}, ${within}/${results.length} within`;
  });
  console.log(`  ${perAxis.join("\n  ")}`);
}

async function main() {
  const settings = resolveAi((name) => process.env[name]);
  if (settings.problem === "invalid_ai_provider") {
    console.error('AI_PROVIDER must be "gemini" or "anthropic".');
    process.exit(1);
  }
  if (settings.problem) {
    const keyName = settings.provider === "gemini" ? "GEMINI_API_KEY" : "ANTHROPIC_API_KEY";
    console.error(`Set ${keyName} in your shell first.`);
    process.exit(1);
  }
  console.log(`Scoring with ${settings.provider} / ${settings.model}`);
  const batched = process.argv.includes("--batched");
  const fileArg = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  const filePath = fileArg ?? "data/taste-answer-key.xlsx";
  const key = await readAnswerKey(filePath);
  if (key.length === 0) {
    console.error(`No fully scored rows in ${filePath}.`);
    process.exit(1);
  }

  const results = [];
  if (batched) {
    const candidates = key.map((row, idx) => {
      const norm = normalizeDishArchetype(row.dish, row.description, null);
      return { row, archetypeKey: `${norm.archetypeKey}#${idx}`, canonicalName: norm.canonicalName };
    });
    for (let i = 0; i < candidates.length; i += 25) {
      const slice = candidates.slice(i, i + 25);
      const batchResp = await generateJson(settings, {
        system: SYSTEM_PROMPT,
        user: buildBatchTaggingPrompt(
          slice.map((c) => ({
            archetypeKey: c.archetypeKey,
            canonicalName: c.canonicalName,
            description: c.row.description,
          })),
        ),
        schema: BATCH_OUTPUT_SCHEMA,
        maxOutputTokens: 8000,
      });
      const byKey = new Map((batchResp?.items ?? []).map((item) => [item.archetype_key, item]));
      for (const c of slice) {
        const raw = byKey.get(c.archetypeKey);
        if (!raw) continue;
        const sanitized = validateAndSanitizeTasteTag(
          { name: c.row.dish, description: c.row.description },
          Object.fromEntries(TASTE_AXES.map((axis) => [axis, Number(raw[axis])])),
          Number(raw.confidence),
        );
        const aiScores = TASTE_AXES.map((axis) => sanitized.scores[axis]);
        const diffs = aiScores.map((score, index) => Math.abs(score - c.row.scores[index]));
        results.push({ ...c.row, aiScores, diffs, confidence: sanitized.confidence });
      }
    }
  } else {
    for (const row of key) {
      try {
        const ai = await scoreDish(settings, row);
        const sanitized = validateAndSanitizeTasteTag(
          { name: row.dish, description: row.description },
          Object.fromEntries(TASTE_AXES.map((axis) => [axis, Number(ai[axis])])),
          Number(ai.confidence),
        );
        const aiScores = TASTE_AXES.map((axis) => sanitized.scores[axis]);
        const diffs = aiScores.map((score, index) => Math.abs(score - row.scores[index]));
        results.push({ ...row, aiScores, diffs, confidence: sanitized.confidence });
        const misses = TASTE_AXES.flatMap((axis, index) =>
          diffs[index] > TOLERANCE
            ? [`${axis} you ${row.scores[index]} vs AI ${aiScores[index]}`]
            : [],
        );
        console.log(
          `${misses.length === 0 ? "ok  " : "MISS"} ${row.dish} (confidence ${sanitized.confidence})` +
            (misses.length > 0 ? `: ${misses.join(", ")}` : ""),
        );
      } catch (error) {
        console.log(`FAIL ${row.dish}: ${error.message}`);
      }
    }
  }

  const isExample = (result) => PROMPT_EXAMPLES.has(result.dish.toLowerCase());
  summarise(
    "Answer key (excluding prompt examples)",
    results.filter((result) => !isExample(result)),
  );
  summarise("Prompt examples", results.filter(isExample));
}

await main();
