#!/usr/bin/env node
// OCI VM Google sign-in switch (ops/oci/hungry-prod/google-signin.sh). Run: node --test scripts/__tests__/oci_google_signin.test.mjs
// Uses a fake `docker` and REMOTE_TEST=1 so it runs in a temp folder with no VM and no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const SCRIPT = path.resolve("ops/oci/hungry-prod/google-signin.sh");

function sandbox({ googleOn = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "oci-google-"));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  const envFile = path.join(root, ".env");
  fs.writeFileSync(envFile, "POSTGRES_PASSWORD=keepme\nAUTH_GOOGLE_ENABLED=false\n", {
    mode: 0o600,
  });
  const log = path.join(root, "docker.log");
  fs.writeFileSync(
    path.join(bin, "docker"),
    `#!/usr/bin/env bash\necho "$@" >> "${log}"\n` +
      `if [[ "$*" == *wget* ]]; then echo '{"external":{"google":${googleOn}}}'; fi\n`,
    { mode: 0o755 },
  );
  return { root, bin, envFile, log };
}

function run(sb, input) {
  return spawnSync("bash", [SCRIPT], {
    input,
    env: {
      PATH: `${sb.bin}:/usr/bin:/bin`,
      HOME: sb.root,
      REMOTE_TEST: "1",
      ENV_FILE: sb.envFile,
      STACK_DIR: sb.root,
    },
    encoding: "utf8",
  });
}

test("writes the three Google values, recreates only auth, and never prints the secret", () => {
  const sb = sandbox();
  const r = run(sb, "1234-abc.apps.googleusercontent.com\nTOPSECRETVALUE\n");
  assert.equal(r.status, 0, r.stderr);
  const env = fs.readFileSync(sb.envFile, "utf8");
  assert.match(env, /^AUTH_GOOGLE_ENABLED=true$/m);
  assert.match(env, /^GOOGLE_CLIENT_ID=1234-abc\.apps\.googleusercontent\.com$/m);
  assert.match(env, /^GOOGLE_CLIENT_SECRET=TOPSECRETVALUE$/m);
  assert.match(env, /^POSTGRES_PASSWORD=keepme$/m, "other values stay");
  assert.equal(fs.statSync(sb.envFile).mode & 0o777, 0o600);
  assert.doesNotMatch(r.stdout + r.stderr, /TOPSECRETVALUE/);
  assert.match(fs.readFileSync(sb.log, "utf8"), /compose up -d --no-deps auth/);
  assert.match(r.stdout, /Google sign-in is ON/);
});

test("a client ID that is not a Google one changes nothing", () => {
  const sb = sandbox();
  const r = run(sb, "not-a-google-id\nSECRET\n");
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(fs.readFileSync(sb.envFile, "utf8"), /GOOGLE_CLIENT/);
  assert.equal(fs.existsSync(sb.log), false, "auth was not recreated");
});

test("fails loudly when GoTrue does not report Google as on", () => {
  const sb = sandbox({ googleOn: false });
  const r = run(sb, "1234-abc.apps.googleusercontent.com\nSECRET\n");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /did not report Google as on/);
});

test("Enter on both prompts keeps the stored values and still switches it on", () => {
  const sb = sandbox();
  fs.appendFileSync(
    sb.envFile,
    "GOOGLE_CLIENT_ID=old.apps.googleusercontent.com\nGOOGLE_CLIENT_SECRET=oldsecret\n",
  );
  const r = run(sb, "\n\n");
  assert.equal(r.status, 0, r.stderr);
  const env = fs.readFileSync(sb.envFile, "utf8");
  assert.match(env, /^GOOGLE_CLIENT_ID=old\.apps\.googleusercontent\.com$/m);
  assert.match(env, /^GOOGLE_CLIENT_SECRET=oldsecret$/m);
  assert.match(env, /^AUTH_GOOGLE_ENABLED=true$/m);
});
