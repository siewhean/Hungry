#!/usr/bin/env node
// Scored taste import (scripts/taste/scored-import.mjs). Run: node --test scripts/__tests__/taste_scored_import.test.mjs
// The apply/undo test needs Postgres server binaries (initdb, pg_ctl, psql) and skips without them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertSafeLabel,
  backupTableName,
  buildApplySql,
  buildScoredArchetypes,
  buildUndoSql,
  expandToDishes,
  groupResultFiles,
  parseBatchFileName,
  validateAnswer,
} from "../taste/scored-import.mjs";

const keys = new Set(["chicken rice", "laksa", "cake"]);
const ok = (k, s = [1, 2, 3, 4, 5, 6], c = 0.8) => ({ k, s, c });

test("parseBatchFileName reads batch and copy number", () => {
  assert.deepEqual(parseBatchFileName("batch-084.json"), { batch: 84, copy: 0 });
  assert.deepEqual(parseBatchFileName("batch-084 (2).json"), { batch: 84, copy: 2 });
  assert.equal(parseBatchFileName("notes.json"), null);
});

test("groupResultFiles puts the newest copy first and reports stray files", () => {
  const { byBatch, ignored } = groupResultFiles([
    { name: "batch-084.json", mtimeMs: 10 },
    { name: "batch-084 (1).json", mtimeMs: 30 },
    { name: "batch-001.json", mtimeMs: 5 },
    { name: "validation_report.json", mtimeMs: 1 },
  ]);
  assert.deepEqual(byBatch.get(84).map((f) => f.name), ["batch-084 (1).json", "batch-084.json"]);
  assert.deepEqual(ignored, ["validation_report.json"]);
});

test("validateAnswer rejects altered keys, bad scores and bad confidence", () => {
  assert.ok(validateAnswer(ok("laksa"), keys).row);
  assert.equal(validateAnswer(ok("laksa & rice"), keys).reason, "unknown_key");
  assert.equal(validateAnswer(ok("laksa", [1, 2, 3]), keys).reason, "bad_scores");
  assert.equal(validateAnswer(ok("laksa", [1, 2, 3, 4, 5, 10.5]), keys).reason, "bad_scores");
  assert.equal(validateAnswer(ok("laksa", [1, 2, 3, 4, 5, 6.3]), keys).reason, "bad_scores");
  assert.equal(validateAnswer(ok("laksa", undefined, 1.2), keys).reason, "bad_confidence");
  assert.equal(validateAnswer(null, keys).reason, "not_object");
});

test("buildScoredArchetypes drops low confidence, duplicate keys and disagreeing copies", () => {
  const allowed = new Map([[1, keys], [2, keys]]);
  const batches = [
    { batch: 1, copies: [[ok("chicken rice"), ok("laksa", undefined, 0.5), ok("cake"), ok("cake")]] },
    {
      batch: 2,
      copies: [
        [ok("chicken rice", [1, 1, 1, 1, 1, 1]), ok("laksa", [2, 2, 2, 2, 2, 2])],
        [ok("chicken rice", [1, 1, 1, 1, 1, 6.5]), ok("laksa", [2, 2, 2, 2, 2, 4])],
      ],
    },
  ];
  const { scored, stats } = buildScoredArchetypes(batches, allowed);
  assert.deepEqual([...scored.keys()].sort(), ["chicken rice", "laksa"]);
  assert.equal(stats.lowConfidence, 1);
  assert.equal(stats.invalid.duplicate_key, 1);
  assert.equal(stats.disagreeingCopies, 1);
  // The newest copy wins when copies agree within the limit.
  assert.deepEqual(scored.get("laksa").scores, [2, 2, 2, 2, 2, 2]);
});

test("expandToDishes copies the scorer's values and skips dishes in two archetypes", () => {
  const scored = new Map([
    ["a", { scores: [7, 0, 0, 1, 6, 4], confidence: 0.9 }],
    ["b", { scores: [1, 1, 1, 1, 1, 1], confidence: 0.9 }],
  ]);
  const manifest = [
    { archetypeKey: "a", dishes: [{ dish_id: "d1" }, { dish_id: "d2" }] },
    { archetypeKey: "b", dishes: [{ dish_id: "d2" }, { dish_id: "d3" }] },
    { archetypeKey: "c", dishes: [{ dish_id: "d4" }] },
  ];
  const { rows, conflicts } = expandToDishes(manifest, scored);
  assert.equal(conflicts, 1);
  assert.deepEqual(rows.map((r) => r.dishId).sort(), ["d1", "d3"]);
  assert.deepEqual(rows.find((r) => r.dishId === "d1").scores, [7, 0, 0, 1, 6, 4]);
});

test("labels are restricted to safe identifiers", () => {
  assert.equal(assertSafeLabel("manual_llm_pack_20261223"), "manual_llm_pack_20261223");
  for (const bad of ["", "Drop Table", "a;b", "x'y", "1abc", "ab"]) assert.throws(() => assertSafeLabel(bad));
  assert.equal(backupTableName("my_label"), "rollback_archive.taste_import_my_label");
});

test("apply SQL checks the trigger, locks, backs up first and only replaces placeholders", () => {
  const rows = [{ dishId: "dish-'x", scores: [1, 2, 3, 4, 5, 6], confidence: 0.8 }];
  const sql = buildApplySql(rows, "manual_llm_pack_test");
  assert.match(sql, /trg_sync_dish_taste_vector_col/);
  assert.match(sql, /LOCK TABLE public\.dish_taste_vectors IN SHARE ROW EXCLUSIVE MODE/);
  assert.ok(sql.indexOf("CREATE TABLE rollback_archive") < sql.indexOf("INSERT INTO public.dish_taste_vectors"));
  assert.match(sql, /source IN \('default', 'category_baseline', 'claude_tagging_v1'\)/);
  assert.match(sql, /'dish-''x'/);
  assert.match(sql, /archived_at IS NULL AND NOT d\.merchant_draft/);
  assert.ok(sql.trim().endsWith("COMMIT;"));
  const undo = buildUndoSql("manual_llm_pack_test");
  assert.match(undo, /t\.source = 'manual_llm_pack_test'/);
  assert.match(undo, /NOT b\.existed/);
});

const PGBIN = ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/17/bin", "/usr/lib/postgresql/15/bin"].find((d) =>
  fs.existsSync(path.join(d, "initdb")),
);

test("apply then undo on a real Postgres restores every row", { skip: !PGBIN }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "taste-import-"));
  const data = path.join(root, "data");
  const port = String(55000 + (process.pid % 5000));
  const asPg = (cmd, args, input) => {
    const prefix = process.getuid?.() === 0 ? ["runuser", "-u", "postgres", "--"] : [];
    return spawnSync(prefix[0] ?? cmd, [...prefix.slice(1), ...(prefix.length ? [cmd] : []), ...args], {
      encoding: "utf8",
      input,
    });
  };
  if (process.getuid?.() === 0) {
    fs.chmodSync(root, 0o777);
    spawnSync("chown", ["-R", "postgres", root]);
  }
  const bin = (n) => path.join(PGBIN, n);
  assert.equal(asPg(bin("initdb"), ["-D", data, "-U", "postgres", "-A", "trust"]).status, 0);
  assert.equal(
    asPg(bin("pg_ctl"), ["-D", data, "-o", `-p ${port} -k ${root}`, "-l", path.join(root, "log"), "-w", "start"]).status,
    0,
  );
  try {
    const psql = (sql) => {
      const r = asPg(bin("psql"), ["-h", root, "-p", port, "-U", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-At", "-f", "-"], sql);
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    psql(`
      create table dishes (id text primary key, archived_at timestamptz, merchant_draft boolean not null default false);
      create table dish_taste_vectors (
        dish_id text primary key references dishes(id),
        sweet numeric(4,2) not null default 5, spicy numeric(4,2) not null default 5, sour numeric(4,2) not null default 5,
        salty numeric(4,2) not null default 5, rich numeric(4,2) not null default 5, aromatic numeric(4,2) not null default 5,
        vector float8[], confidence numeric(4,3) not null default 0, source text not null default 'default',
        updated_at timestamptz not null default now());
      create function sync_vec() returns trigger language plpgsql as $$ begin
        new.vector := array[new.sweet,new.spicy,new.sour,new.salty,new.rich,new.aromatic]::float8[]; return new; end $$;
      create trigger trg_sync_dish_taste_vector_col before insert or update of sweet, spicy, sour, salty, rich, aromatic
        on dish_taste_vectors for each row execute function sync_vec();
      insert into dishes (id, archived_at, merchant_draft) values ('new1', null, false), ('lowconf', null, false), ('trusted', null, false), ('community', null, false), ('archived', now(), false), ('draft', null, true);
      insert into dish_taste_vectors (dish_id, sweet, confidence, source) values
        ('lowconf', 9, 0.4, 'category_baseline'), ('trusted', 9, 0.9, 'manual_llm_batch_v2'), ('community', 9, 0.2, 'community');
    `);
    const before = psql("select dish_id, sweet, confidence, source, updated_at from dish_taste_vectors order by 1");
    const rows = ["new1", "lowconf", "trusted", "community", "archived", "draft", "gone"].map((dishId) => ({
      dishId,
      scores: [1, 2, 3, 4, 5, 6],
      confidence: 0.8,
    }));
    const label = "manual_llm_pack_test";
    // "gone" has no dishes row: it must be skipped, not fail the foreign key.
    const out = psql(buildApplySql(rows, label));
    assert.equal(out, "1|1\n0"); // inserted 1 (new1), replaced 1 (lowconf), no vector left empty
    assert.equal(psql(`select count(*) from dish_taste_vectors where source = '${label}'`), "2");
    assert.equal(psql("select vector from dish_taste_vectors where dish_id = 'new1'"), "{1,2,3,4,5,6}");
    assert.equal(psql("select source from dish_taste_vectors where dish_id in ('trusted','community') order by dish_id"), "community\nmanual_llm_batch_v2");
    // A second run with the same label is refused.
    const rerun = asPg(bin("psql"), ["-h", root, "-p", port, "-U", "postgres", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"], buildApplySql(rows, label));
    assert.notEqual(rerun.status, 0);
    // A row changed after the import (different source) is left alone by undo.
    psql("update dish_taste_vectors set source = 'community', sweet = 3 where dish_id = 'new1'");
    psql(buildUndoSql(label));
    const after = psql("select dish_id, sweet, confidence, source, updated_at from dish_taste_vectors where dish_id <> 'new1' order by 1");
    assert.equal(after, before);
    assert.equal(psql("select sweet from dish_taste_vectors where dish_id = 'new1'"), "3.00");
  } finally {
    asPg(bin("pg_ctl"), ["-D", data, "-m", "immediate", "stop"]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});
