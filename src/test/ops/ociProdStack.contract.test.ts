// Contract for the self-hosted prod stack on the OCI VM (ops/oci/hungry-prod).
// The VM is shared with matchday-*, so these rules protect it: memory limits on every container,
// nothing public except through the Cloudflare Tunnel, ports 80/443 untouched, no secret in git.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

// js-yaml ships no type declarations here; load it untyped.
const yaml = createRequire(path.join(process.cwd(), "package.json"))("js-yaml") as {
  load(source: string): unknown;
};

const DIR = path.join(process.cwd(), "ops", "oci", "hungry-prod");
const read = (name: string) => fs.readFileSync(path.join(DIR, name), "utf8");

type Service = {
  image?: string;
  mem_limit?: string;
  ports?: string[];
  environment?: Record<string, unknown>;
  env_file?: string[];
};
const compose = yaml.load(read("docker-compose.yml")) as {
  name: string;
  services: Record<string, Service>;
};
const services = Object.entries(compose.services);

test("prod compose runs the services prod needs and nothing else", () => {
  assert.equal(compose.name, "hungry-prod");
  assert.deepEqual(Object.keys(compose.services).sort(), [
    "auth",
    "cloudflared",
    "db",
    "functions",
    "kong",
    "rest",
    "storage",
  ]);
});

test("the database runs the init SQL in an order that creates every role before roles.sql uses it", () => {
  const db = compose.services.db as { volumes?: string[] };
  const mounts = (db.volumes ?? []).filter((v) => v.includes("/init-scripts/"));
  const names = mounts.map((v) => path.basename(v.split(":")[1] ?? ""));
  assert.deepEqual(names, ["98-webhooks.sql", "99-roles.sql", "99-jwt.sql"]);
  // webhooks.sql is what creates supabase_functions_admin; roles.sql alters its password.
  assert.match(read("db/webhooks.sql"), /CREATE USER supabase_functions_admin/);
  assert.match(read("db/roles.sql"), /ALTER USER supabase_functions_admin/);
});

test("every container has a memory limit so matchday cannot be starved", () => {
  for (const [name, svc] of services) {
    assert.ok(svc.mem_limit, `${name} has no mem_limit`);
  }
});

test("only the database and kong publish a port, both on 127.0.0.1, never 80 or 443", () => {
  for (const [name, svc] of services) {
    for (const port of svc.ports ?? []) {
      assert.ok(["db", "kong"].includes(name), `${name} must not publish ports`);
      assert.match(port, /^127\.0\.0\.1:\d+:\d+$/, `${name}: ${port} must bind 127.0.0.1`);
      assert.doesNotMatch(
        port,
        /^127\.0\.0\.1:(80|443):/,
        `${name} must not use host port 80 or 443`,
      );
    }
  }
});

test("the database is PostgreSQL 17 like hosted prod, and images are pinned", () => {
  assert.match(compose.services.db.image ?? "", /^supabase\/postgres:17\./);
  for (const [name, svc] of services) {
    const image = svc.image ?? "";
    if (name === "cloudflared") continue; // pinned through CLOUDFLARED_IMAGE after the first run
    assert.match(image, /:v?\d/, `${name} image must carry a version tag: ${image}`);
    assert.doesNotMatch(image, /:latest$/);
  }
});

test("no secret value is written in the compose file", () => {
  const secretKey = /(PASSWORD|SECRET|TOKEN|_KEY|SECRETS)$/i;
  for (const [name, svc] of services) {
    for (const [key, value] of Object.entries(svc.environment ?? {})) {
      if (!secretKey.test(key)) continue;
      assert.match(
        String(value),
        /^\$\{[A-Z_]+(:-[^}]*)?\}$/,
        `${name}.${key} must come from .env`,
      );
    }
  }
});

test("function secrets are kept apart from the database password", () => {
  assert.deepEqual(compose.services.functions.env_file, [".env.functions"]);
  for (const [name, svc] of services) {
    if (name === "functions") continue;
    assert.equal(svc.env_file, undefined, `${name} must not read .env.functions`);
  }
});

test("auth settings match supabase/config.toml", () => {
  const env = compose.services.auth.environment ?? {};
  assert.equal(env.GOTRUE_PASSWORD_MIN_LENGTH, 10);
  assert.equal(env.GOTRUE_MAILER_OTP_LENGTH, 8);
  assert.equal(env.GOTRUE_MAILER_AUTOCONFIRM, "false");
  assert.equal(env.GOTRUE_RATE_LIMIT_EMAIL_SENT, 200);
  assert.equal(env.GOTRUE_MFA_TOTP_ENROLL_ENABLED, "false");
  assert.equal(env.GOTRUE_HOOK_SEND_EMAIL_ENABLED, "true");
  const allowList = String(env.GOTRUE_URI_ALLOW_LIST).split(",");
  const config = fs.readFileSync(path.join(process.cwd(), "supabase", "config.toml"), "utf8");
  for (const uri of config.match(/hungry:\/\/auth\/[a-z-]+/g) ?? []) {
    assert.ok(allowList.includes(uri), `${uri} missing from GOTRUE_URI_ALLOW_LIST`);
  }
  const merchantReset = "https://usehungry.com/api/merchant/reset-password";
  assert.ok(config.includes(`"${merchantReset}"`), "merchant reset URL missing from config.toml");
  assert.ok(
    allowList.includes(merchantReset),
    "merchant reset URL missing from GOTRUE_URI_ALLOW_LIST",
  );
});

test("kong routes auth, rest, storage and functions, and leaves emailed links open", () => {
  const rendered = read("kong.yml.template").replace(/\$\{(ANON_KEY|SERVICE_ROLE_KEY)\}/g, "key");
  const kong = yaml.load(rendered) as {
    services: { name: string; routes: { paths: string[] }[]; plugins: { name: string }[] }[];
  };
  const byPath = new Map(
    kong.services.flatMap((s) => s.routes.flatMap((r) => r.paths.map((p) => [p, s] as const))),
  );
  for (const p of [
    "/auth/v1/",
    "/rest/v1/",
    "/storage/v1/",
    "/functions/v1/",
    "/auth/v1/verify",
    "/auth/v1/callback",
    "/auth/v1/authorize",
  ]) {
    assert.ok(byPath.has(p), `kong has no route for ${p}`);
  }
  for (const p of ["/auth/v1/verify", "/auth/v1/callback", "/auth/v1/authorize"]) {
    assert.ok(
      !byPath.get(p)!.plugins.some((pl) => pl.name === "key-auth"),
      `${p} must not need an apikey`,
    );
  }
  for (const p of ["/auth/v1/", "/rest/v1/"]) {
    assert.ok(
      byPath.get(p)!.plugins.some((pl) => pl.name === "key-auth"),
      `${p} needs key-auth`,
    );
  }
  assert.doesNotMatch(
    read("kong.yml.template"),
    /eyJ[A-Za-z0-9_-]{20,}/,
    "no real key in the template",
  );
});

test("env examples hold no secret values and setup.sh locks the files down", () => {
  for (const file of [".env.example", ".env.functions.example"]) {
    for (const line of read(file).split("\n")) {
      if (/^\s*#|^\s*$/.test(line)) continue;
      const [key, value = ""] = line.split(/=(.*)/s);
      if (/(PASSWORD|SECRET|TOKEN|_KEY|DSN|KEY)$/.test(key))
        assert.equal(value.trim(), "", `${file}: ${key} must be empty`);
    }
  }
  const setup = read("setup.sh");
  assert.match(setup, /chmod 600 \.env/);
  assert.match(setup, /set -euo pipefail/);
  const commands = setup
    .split("\n")
    .filter((l) => !/^\s*(echo|#)/.test(l))
    .join("\n");
  assert.doesNotMatch(
    commands,
    /docker compose (up|down|rm)|docker (stop|rm|kill)/,
    "setup.sh must not start or stop containers",
  );
});

test("every Edge Function secret in the code has a slot in .env.functions.example", () => {
  const slots = new Set(
    read(".env.functions.example")
      .split("\n")
      .map((l) => l.split("=")[0])
      .filter(Boolean),
  );
  const injected = new Set([
    "SUPABASE_URL",
    "SUPABASE_INTERNAL_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "SB_EXECUTION_ID",
    "SB_REGION",
    "SEND_EMAIL_HOOK_SECRET",
  ]);
  const fnDir = path.join(process.cwd(), "supabase", "functions");
  const used = new Set<string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (p.endsWith(".ts"))
        for (const m of fs
          .readFileSync(p, "utf8")
          .matchAll(/Deno\.env\.get\(\s*["']([A-Z0-9_]+)["']/g))
          used.add(m[1]);
    }
  };
  walk(fnDir);
  const missing = [...used].filter((n) => !slots.has(n) && !injected.has(n));
  assert.deepEqual(
    missing,
    [],
    `add these to ops/oci/hungry-prod/.env.functions.example: ${missing.join(", ")}`,
  );
});

test("the functions router exempts exactly the verify_jwt = false functions and the compose turns checks on", () => {
  const functions = compose.services.functions as Service;
  assert.equal(String((functions.environment ?? {}).VERIFY_JWT), "true");
  const script = read("functions-sync.sh");
  assert.match(script, /NO_JWT_FUNCTIONS/);
  assert.match(script, /supabase\/config\.toml|CONFIG=/);
  const config = fs.readFileSync(path.join(process.cwd(), "supabase", "config.toml"), "utf8");
  const off = [
    ...config.matchAll(/\[functions\.([a-z0-9-]+)\]\s*\n\s*verify_jwt\s*=\s*false/g),
  ].map((m) => m[1]);
  for (const name of off) {
    assert.ok(
      fs.existsSync(path.join(process.cwd(), "supabase", "functions", name, "index.ts")),
      name,
    );
  }
  assert.equal(off.length, 7);
});

test("PostgREST keeps its database connections warm instead of closing them after 30 s idle", () => {
  const env = (compose.services.rest as Service).environment ?? {};
  // The first call on a new connection costs seconds; idle connections must outlive quiet spells.
  const seconds = (value: unknown) => Number(String(value).replace(/^\$\{[A-Z_]+:-(\d+)\}$/, "$1"));
  assert.ok(seconds(env.PGRST_DB_POOL_MAX_IDLETIME) >= 3600, "idle time under an hour");
  assert.ok(seconds(env.PGRST_DB_POOL_MAX_LIFETIME) >= 3600, "lifetime under an hour");
});

test("the catalog timing script only reads: everything runs in a transaction that rolls back", () => {
  const sql = read("perf/catalog-timing.sql");
  assert.match(sql, /^begin;$/im);
  assert.match(sql, /^rollback;\s*$/m);
  assert.doesNotMatch(sql, /^commit;/im);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from)\s+(public|app_private|auth)\./i);
  const script = read("perf/time-catalog.sh");
  // The anon key is read from the checkout, never typed into the script.
  assert.match(script, /EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(script, /eyJ[A-Za-z0-9_-]{20,}/);
});

test("the catalog warm-up only reads, as the anon role, and logs failures", () => {
  const sql = read("perf/warm-catalog.sql");
  assert.match(sql, /^begin(?:\s+read\s+only)?;$/im);
  assert.match(sql, /^rollback;\s*$/m);
  assert.doesNotMatch(sql, /^commit;/im);
  assert.doesNotMatch(sql, /\b(insert into|update|delete from|truncate|alter|drop|create)\s/i);
  assert.match(sql, /role.*anon/i);
  assert.match(sql, /statement_timeout/);
  // The same reads Search makes, so their index pages stay in memory.
  for (const rpc of ["catalog_suggest", "catalog_raw_dishes_page", "catalog_raw_venues_page"]) {
    assert.match(sql, new RegExp(`public\\.${rpc}\\(`));
  }
  const script = read("perf/warm-catalog.sh");
  assert.match(script, /set -euo pipefail/);
  assert.match(script, /docker exec -i "\$DB_CONTAINER" psql/);
  assert.match(script, /FAILED[\s\S]*exit 1/);
  assert.match(script, /MAX_LOG_BYTES/);
  const readme = read("README.md");
  assert.match(readme, /(?:\*\/5|\*) \* \* \* \* .*perf\/warm-catalog\.sh/);
});
