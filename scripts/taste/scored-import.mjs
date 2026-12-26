/**
 * Pure helpers for importing hand-scored taste archetypes (the "taste evaluation pack")
 * into public.dish_taste_vectors using the scorer's values as they are: no modifier shifts
 * and no dessert guardrail. The CLI (import-scored-archetypes.mjs) only writes SQL files;
 * nothing here touches a database.
 */

export const AXES = ["sweet", "spicy", "sour", "salty", "rich", "aromatic"];
export const MIN_CONFIDENCE = 0.7;
export const MAX_COPY_DISAGREEMENT = 3;

// Existing rows that may be replaced: unscored placeholders and earlier low-confidence guesses.
export const REPLACEABLE_SOURCES = ["default", "category_baseline", "claude_tagging_v1"];

const LABEL_RE = /^[a-z][a-z0-9_]{2,40}$/;
const BATCH_FILE_RE = /^batch-(\d+)(?: \((\d+)\))?\.json$/i;

export function assertSafeLabel(label) {
  if (typeof label !== "string" || !LABEL_RE.test(label)) {
    throw new Error(`Unsafe label "${label}": use lowercase letters, digits and underscores (3-41 chars).`);
  }
  return label;
}

/** `batch-084 (2).json` -> { batch: 84, copy: 2 }; `batch-084.json` -> copy 0; anything else -> null. */
export function parseBatchFileName(name) {
  const m = BATCH_FILE_RE.exec(String(name));
  return m ? { batch: Number(m[1]), copy: m[2] ? Number(m[2]) : 0 } : null;
}

/**
 * Groups result files by batch. `files` is [{ name, mtimeMs }]. Returns Map(batch -> files newest first).
 * Files with other names are returned in `ignored`.
 */
export function groupResultFiles(files) {
  const byBatch = new Map();
  const ignored = [];
  for (const file of files) {
    const parsed = parseBatchFileName(file.name);
    if (!parsed) {
      ignored.push(file.name);
      continue;
    }
    if (!byBatch.has(parsed.batch)) byBatch.set(parsed.batch, []);
    byBatch.get(parsed.batch).push({ ...file, ...parsed });
  }
  for (const list of byBatch.values()) {
    list.sort((a, b) => b.mtimeMs - a.mtimeMs || a.copy - b.copy);
  }
  return { byBatch, ignored };
}

function isHalfStep(n) {
  return Number.isFinite(n) && n >= 0 && n <= 10 && Number.isInteger(n * 2);
}

/** Validates one compact `{ k, s: [6], c }` answer. Returns { row } or { reason }. */
export function validateAnswer(item, allowedKeys) {
  if (!item || typeof item !== "object") return { reason: "not_object" };
  const key = item.k;
  if (typeof key !== "string" || !key) return { reason: "no_key" };
  if (!allowedKeys.has(key)) return { reason: "unknown_key" };
  if (!Array.isArray(item.s) || item.s.length !== 6) return { reason: "bad_scores" };
  const scores = item.s.map(Number);
  if (!scores.every(isHalfStep)) return { reason: "bad_scores" };
  const confidence = Number(item.c);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { reason: "bad_confidence" };
  return { row: { key, scores, confidence } };
}

function maxDeviation(a, b) {
  return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
}

/**
 * Builds the scored archetypes.
 *
 * @param {Array<{batch:number, copies:Array<Array<object>>}>} batches  newest copy first
 * @param {Map<number, Set<string>>} allowedKeysByBatch  archetype keys each batch asked about
 * @param {{minConfidence?:number, maxCopyDisagreement?:number}} options
 */
export function buildScoredArchetypes(batches, allowedKeysByBatch, options = {}) {
  const minConfidence = options.minConfidence ?? MIN_CONFIDENCE;
  const maxDisagreement = options.maxCopyDisagreement ?? MAX_COPY_DISAGREEMENT;
  const scored = new Map();
  const stats = {
    batches: batches.length,
    answers: 0,
    valid: 0,
    invalid: { not_object: 0, no_key: 0, unknown_key: 0, bad_scores: 0, bad_confidence: 0, duplicate_key: 0 },
    lowConfidence: 0,
    disagreeingCopies: 0,
    usable: 0,
  };
  for (const { batch, copies } of batches) {
    const allowed = allowedKeysByBatch.get(batch) ?? new Set();
    const perCopy = copies.map((items) => {
      const map = new Map();
      for (const item of items) {
        const result = validateAnswer(item, allowed);
        if (!result.row) {
          stats.invalid[result.reason] += 1;
        } else if (map.has(result.row.key)) {
          stats.invalid.duplicate_key += 1;
          map.set(result.row.key, null); // an answer given twice in one file is dropped
        } else {
          map.set(result.row.key, result.row);
        }
      }
      return map;
    });
    stats.answers += copies[0]?.length ?? 0;
    const newest = perCopy[0] ?? new Map();
    for (const [key, row] of newest) {
      if (!row) continue;
      stats.valid += 1;
      const others = perCopy.slice(1).map((m) => m.get(key)).filter(Boolean);
      if (others.some((o) => maxDeviation(o.scores, row.scores) > maxDisagreement)) {
        stats.disagreeingCopies += 1;
        continue;
      }
      if (row.confidence < minConfidence) {
        stats.lowConfidence += 1;
        continue;
      }
      scored.set(key, row);
      stats.usable += 1;
    }
  }
  return { scored, stats };
}

/**
 * Expands scored archetypes over the manifest's dishes. Each dish gets the archetype's
 * values unchanged. A dish listed under two archetypes is skipped entirely.
 */
export function expandToDishes(manifestArchetypes, scored) {
  const rows = new Map();
  const conflicts = new Set();
  for (const archetype of manifestArchetypes) {
    const s = scored.get(archetype.archetypeKey);
    if (!s) continue;
    for (const dish of archetype.dishes ?? []) {
      if (typeof dish.dish_id !== "string" || !dish.dish_id) continue;
      if (rows.has(dish.dish_id)) conflicts.add(dish.dish_id);
      rows.set(dish.dish_id, { dishId: dish.dish_id, scores: s.scores, confidence: s.confidence });
    }
  }
  for (const id of conflicts) rows.delete(id);
  return { rows: [...rows.values()], conflicts: conflicts.size };
}

function sqlText(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

const CHUNK = 1000;

export function backupTableName(label) {
  return `rollback_archive.taste_import_${assertSafeLabel(label)}`;
}

/**
 * One transaction: lock the table against concurrent writers, save the rows that will be
 * replaced (or note that they did not exist), then upsert only missing rows and rows that
 * are low-confidence placeholders. Rows that are archived, drafts, community or merchant
 * values, or already trusted are never touched.
 */
export function buildApplySql(rows, label, minConfidence = MIN_CONFIDENCE) {
  const backup = backupTableName(label);
  const sources = REPLACEABLE_SOURCES.map(sqlText).join(", ");
  const lines = [
    `-- Taste import "${label}": ${rows.length} candidate dishes. Undo: undo.sql from the same run.`,
    "BEGIN;",
    "SET LOCAL lock_timeout = '15s';",
    "SET LOCAL statement_timeout = '15min';",
    `DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.dish_taste_vectors'::regclass
      AND tgname = 'trg_sync_dish_taste_vector_col' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'trg_sync_dish_taste_vector_col is missing: the vector column would not be filled. Apply 20261218190000 first.';
  END IF;
  IF to_regclass('${backup}') IS NOT NULL THEN
    RAISE EXCEPTION 'Backup table ${backup} already exists: this label was used before. Undo it or pick a new label.';
  END IF;
END $$;`,
    "LOCK TABLE public.dish_taste_vectors IN SHARE ROW EXCLUSIVE MODE;",
    "CREATE SCHEMA IF NOT EXISTS rollback_archive;",
    `CREATE TEMP TABLE taste_import_rows (
  dish_id text PRIMARY KEY,
  sweet numeric(4,2) NOT NULL, spicy numeric(4,2) NOT NULL, sour numeric(4,2) NOT NULL,
  salty numeric(4,2) NOT NULL, rich numeric(4,2) NOT NULL, aromatic numeric(4,2) NOT NULL,
  confidence numeric(4,3) NOT NULL
) ON COMMIT DROP;`,
  ];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const values = rows
      .slice(i, i + CHUNK)
      .map((r) => `(${sqlText(r.dishId)}, ${r.scores.join(", ")}, ${r.confidence})`)
      .join(",\n  ");
    lines.push(`INSERT INTO taste_import_rows VALUES\n  ${values};`);
  }
  lines.push(
    `CREATE TABLE ${backup} AS
SELECT r.dish_id, (dtv.dish_id IS NOT NULL) AS existed,
       dtv.sweet AS old_sweet, dtv.spicy AS old_spicy, dtv.sour AS old_sour,
       dtv.salty AS old_salty, dtv.rich AS old_rich, dtv.aromatic AS old_aromatic,
       dtv.confidence AS old_confidence, dtv.source AS old_source, dtv.updated_at AS old_updated_at,
       now() AS archived_at
FROM taste_import_rows r
JOIN public.dishes d ON d.id = r.dish_id AND d.archived_at IS NULL AND NOT d.merchant_draft
LEFT JOIN public.dish_taste_vectors dtv ON dtv.dish_id = r.dish_id
WHERE dtv.dish_id IS NULL OR (dtv.confidence < ${minConfidence} AND dtv.source IN (${sources}));`,
    `ALTER TABLE ${backup} ADD PRIMARY KEY (dish_id);`,
    `INSERT INTO public.dish_taste_vectors (dish_id, sweet, spicy, sour, salty, rich, aromatic, confidence, source, updated_at)
SELECT r.dish_id, r.sweet, r.spicy, r.sour, r.salty, r.rich, r.aromatic, r.confidence, ${sqlText(label)}, now()
FROM taste_import_rows r
JOIN ${backup} b ON b.dish_id = r.dish_id
ON CONFLICT (dish_id) DO UPDATE SET
  sweet = excluded.sweet, spicy = excluded.spicy, sour = excluded.sour,
  salty = excluded.salty, rich = excluded.rich, aromatic = excluded.aromatic,
  confidence = excluded.confidence, source = excluded.source, updated_at = excluded.updated_at
WHERE public.dish_taste_vectors.confidence < ${minConfidence}
  AND public.dish_taste_vectors.source IN (${sources});`,
    `SELECT count(*) FILTER (WHERE NOT existed) AS inserted, count(*) FILTER (WHERE existed) AS replaced FROM ${backup};`,
    `SELECT count(*) AS vector_missing FROM public.dish_taste_vectors WHERE source = ${sqlText(label)} AND vector IS NULL;`,
    "COMMIT;",
    "",
  );
  return lines.join("\n");
}

/** Restores replaced rows and deletes inserted ones, only where the row still carries this label. */
export function buildUndoSql(label) {
  const backup = backupTableName(label);
  return `-- Undo taste import "${label}". Rows changed again since (different source) are left alone.
BEGIN;
SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '15min';
DO $$ BEGIN
  IF to_regclass('${backup}') IS NULL THEN
    RAISE EXCEPTION 'Backup table ${backup} not found: nothing to undo.';
  END IF;
END $$;
LOCK TABLE public.dish_taste_vectors IN SHARE ROW EXCLUSIVE MODE;
UPDATE public.dish_taste_vectors t SET
  sweet = b.old_sweet, spicy = b.old_spicy, sour = b.old_sour, salty = b.old_salty,
  rich = b.old_rich, aromatic = b.old_aromatic, confidence = b.old_confidence,
  source = b.old_source, updated_at = b.old_updated_at
FROM ${backup} b
WHERE b.existed AND t.dish_id = b.dish_id AND t.source = ${sqlText(label)};
DELETE FROM public.dish_taste_vectors t
USING ${backup} b
WHERE NOT b.existed AND t.dish_id = b.dish_id AND t.source = ${sqlText(label)};
SELECT count(*) AS still_labelled FROM public.dish_taste_vectors WHERE source = ${sqlText(label)};
COMMIT;
`;
}
