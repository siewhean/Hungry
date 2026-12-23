#!/usr/bin/env node
// OCI VM nightly backup (ops/oci/hungry-prod/backup/nightly.sh). Run: node --test scripts/__tests__/oci_backup.test.mjs
// Uses fake `docker`, `age` and `rclone` programs, so it needs no database and no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const SCRIPT = path.resolve("ops/oci/hungry-prod/backup/nightly.sh");
const KEY = "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";

function sandbox({ dumpBytes = 2_000_000, tables = 12 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oci-backup-"));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const write = (name, body) => {
    fs.writeFileSync(path.join(bin, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  };
  write(
    "docker",
    `if [[ "$*" == *pg_dump* ]]; then head -c ${dumpBytes} /dev/zero; ` +
      `elif [[ "$*" == *pg_restore* ]]; then cat >/dev/null; for i in $(seq 1 ${tables}); do echo "1; 1 1 TABLE DATA public t$i x"; done; fi`,
  );
  write("age", `out=""; while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; -r) shift 2;; *) in="$1"; shift;; esac; done; { echo "age-encryption.org/v1"; cat "$in"; } >"$out"`);
  write("rclone", `echo "$@" >> "${root}/rclone.log"`);
  return { root, bin, dir: path.join(root, "backups") };
}

function run(sb, env = {}) {
  return spawnSync("bash", [SCRIPT], {
    env: { PATH: `${sb.bin}:/usr/bin:/bin`, HOME: sb.root, BACKUP_DIR: sb.dir, ...env },
    encoding: "utf8",
  });
}

test("keeps one encrypted file, leaves no plain-text dump, and copies off the VM", () => {
  const sb = sandbox();
  const r = run(sb, { BACKUP_AGE_PUBLIC_KEY: KEY, BACKUP_RCLONE_REMOTE: "oci:hungry-backups" });
  assert.equal(r.status, 0, r.stderr);
  const files = fs.readdirSync(sb.dir);
  assert.equal(files.length, 1, files.join(","));
  assert.match(files[0], /^hungry-prod-\d{8}T\d{6}Z\.dump\.age$/);
  assert.match(fs.readFileSync(path.join(sb.dir, files[0]), "utf8").slice(0, 22), /^age-encryption.org/);
  assert.match(fs.readFileSync(path.join(sb.root, "rclone.log"), "utf8"), /copy .*\.dump\.age oci:hungry-backups --immutable/);
});

test("refuses a private key, a missing key, a tiny dump and a dump with too few tables", () => {
  const secret = run(sandbox(), { BACKUP_AGE_PUBLIC_KEY: "AGE-SECRET-KEY-1ABC" });
  assert.notEqual(secret.status, 0);
  assert.match(secret.stderr, /age public key/);

  assert.notEqual(run(sandbox(), {}).status, 0);

  const tiny = sandbox({ dumpBytes: 100 });
  const t = run(tiny, { BACKUP_AGE_PUBLIC_KEY: KEY });
  assert.notEqual(t.status, 0);
  assert.match(t.stderr, /refusing to keep it/);
  assert.deepEqual(fs.readdirSync(tiny.dir), [], "nothing is left behind after a failed backup");

  const few = sandbox({ tables: 3 });
  const f = run(few, { BACKUP_AGE_PUBLIC_KEY: KEY });
  assert.notEqual(f.status, 0);
  assert.deepEqual(fs.readdirSync(few.dir), []);
});

test("warns when no off-VM copy is configured and prunes copies older than the retention", () => {
  const sb = sandbox();
  fs.mkdirSync(sb.dir, { recursive: true });
  const old = path.join(sb.dir, "hungry-prod-20200101T000000Z.dump.age");
  fs.writeFileSync(old, "old");
  const longAgo = new Date(Date.now() - 40 * 86400_000);
  fs.utimesSync(old, longAgo, longAgo);
  const r = run(sb, { BACKUP_AGE_PUBLIC_KEY: KEY });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /only on the VM/);
  assert.equal(fs.existsSync(old), false, "the 40-day-old copy is pruned");
});

// run-nightly.sh: the cron entry point that emails the owner when a night goes wrong.
const WRAPPER = path.resolve("ops/oci/hungry-prod/backup/run-nightly.sh");

function wrapperSandbox({ nightlyExit = 0, diskPct = 40 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oci-backup-wrap-"));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const write = (file, body) =>
    fs.writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  const nightly = path.join(root, "nightly.sh");
  write(nightly, `echo "fake backup ran"; exit ${nightlyExit}`);
  write(
    path.join(bin, "df"),
    `echo "Filesystem 1024-blocks Used Available Capacity Mounted"; echo "/dev/sda 100 ${diskPct} 60 ${diskPct}% /"`,
  );
  write(path.join(bin, "curl"), `printf '%s\\n' "$@" >> "${root}/curl.log"`);
  const envFile = path.join(root, ".env.functions");
  fs.writeFileSync(
    envFile,
    "RESEND_API_KEY=re_test\nRESEND_FROM=Hungry <alerts@example.com>\nREPORT_DIGEST_TO=owner@example.com\n",
  );
  return { root, bin, nightly, envFile, curlLog: path.join(root, "curl.log") };
}

function runWrapper(sb, env = {}) {
  return spawnSync("bash", [WRAPPER], {
    env: {
      PATH: `${sb.bin}:/usr/bin:/bin`,
      HOME: sb.root,
      NIGHTLY_SCRIPT: sb.nightly,
      FUNCTIONS_ENV_FILE: sb.envFile,
      BACKUP_DIR: path.join(sb.root, "backups"),
      ...env,
    },
    encoding: "utf8",
  });
}

test("a clean night sends no email and exits 0", () => {
  const sb = wrapperSandbox();
  const r = runWrapper(sb, { BACKUP_RCLONE_REMOTE: "oci:hungry-backups" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /backup-check ok/);
  assert.equal(fs.existsSync(sb.curlLog), false, "no alert on a good night");
});

test("a failed backup, a VM-only copy or a full disk emails the owner and exits non-zero", () => {
  const failed = wrapperSandbox({ nightlyExit: 1 });
  const r1 = runWrapper(failed, { BACKUP_RCLONE_REMOTE: "oci:hungry-backups" });
  assert.notEqual(r1.status, 0);
  const sent = fs.readFileSync(failed.curlLog, "utf8");
  assert.match(sent, /https:\/\/api\.resend\.com\/emails/);
  assert.match(sent, /owner@example\.com/);
  assert.match(sent, /nightly backup failed/);

  const vmOnly = wrapperSandbox();
  const r2 = runWrapper(vmOnly, {});
  assert.notEqual(r2.status, 0);
  assert.match(fs.readFileSync(vmOnly.curlLog, "utf8"), /exists only on the VM/);

  const full = wrapperSandbox({ diskPct: 91 });
  const r3 = runWrapper(full, { BACKUP_RCLONE_REMOTE: "oci:hungry-backups" });
  assert.notEqual(r3.status, 0);
  assert.match(fs.readFileSync(full.curlLog, "utf8"), /91% full/);
});

test("BACKUP_ALERT_TO overrides the digest recipient", () => {
  const sb = wrapperSandbox({ nightlyExit: 1 });
  runWrapper(sb, { BACKUP_RCLONE_REMOTE: "x:y", BACKUP_ALERT_TO: "ops@example.com" });
  assert.match(fs.readFileSync(sb.curlLog, "utf8"), /ops@example\.com/);
});
