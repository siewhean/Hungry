import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { webcrypto } from "node:crypto";
import * as integrity from "./ocrIntegrity";
import { TIMEOUT_MS } from "../_shared/timeouts";

function handlerHarness(
  options: {
    rpcError?: boolean;
    badCount?: boolean;
    visionError?: boolean;
    cleanupError?: boolean;
    consent?: boolean;
    consentError?: boolean;
    llmFailure?: boolean;
  } = {},
) {
  let handler: (request: Request) => Promise<Response>;
  let rpcCalls = 0;
  const updates: Record<string, unknown>[] = [];
  const logs: unknown[][] = [];
  const filters: [string, unknown][] = [];
  const fetches: { input: string; signal: AbortSignal | null | undefined }[] = [];
  const submission = {
    id: "00000000-0000-0000-0000-000000000001",
    venue_id: "venue",
    building_id: "building",
    submitted_by: "user",
    storage_bucket: "photos",
    storage_path: "menu.png",
    ocr_attempts: 0,
    ocr_status: "pending",
  };
  const service = {
    from(table: string) {
      if (table === "privacy_settings") {
        const privacy = {
          select: () => privacy,
          eq: () => privacy,
          maybeSingle: async () => ({
            data: { ai_search_consent: options.consent !== false },
            error: options.consentError ? { message: "injected consent lookup failure" } : null,
          }),
        };
        return privacy;
      }
      assert.equal(table, "menu_photo_submissions");
      let update: Record<string, unknown> | undefined;
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "in", "lt"]) chain[method] = () => chain;
      chain.eq = (field: string, value: unknown) => {
        filters.push([field, value]);
        return chain;
      };
      chain.update = (value: Record<string, unknown>) => {
        update = value;
        updates.push(value);
        return chain;
      };
      chain.maybeSingle = async () => ({
        data: update ? { ...submission, ...update } : submission,
        error: null,
      });
      chain.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ error: options.cleanupError ? { code: "injected_cleanup" } : null }).then(
          resolve,
        );
      return chain;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (name === "app_can_make_user_request") return { data: true, error: null };
      assert.equal(name, "app_complete_menu_photo_ingestion");
      rpcCalls++;
      assert.deepEqual(JSON.parse(JSON.stringify(args.p_items)), [
        { name: "Tea", price_cents: 500, modifiers: [], extraction_confidence: 0.72 },
      ]);
      return options.rpcError
        ? { data: null, error: { message: "injected persistence failure" } }
        : { data: options.badCount ? null : 1, error: null };
    },
    storage: {
      from: () => ({
        createSignedUrl: async () => ({
          data: { signedUrl: "https://image.example.test/menu" },
          error: null,
        }),
      }),
    },
  };
  const env: Record<string, string> = {
    SUPABASE_URL: "https://db.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test-service",
    SUPABASE_ANON_KEY: "test-anon",
    GOOGLE_CLOUD_VISION_API_KEY: "test-vision",
    GEMINI_API_KEY: options.llmFailure ? "test-ai" : "",
  };
  const code = ts.transpileModule(fs.readFileSync(new URL("./index.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    require: (specifier: string) => {
      if (specifier.endsWith("sentry.ts"))
        return {
          reportFunctionError: async (...args: unknown[]) => {
            logs.push(args);
          },
          serveWithSentry: (name: string, fn: typeof handler) => {
            assert.equal(name, "ingest-menu-photo");
            handler = fn;
          },
        };
      if (specifier.endsWith("timeouts.ts")) return { TIMEOUT_MS };
      if (specifier.startsWith("https:"))
        return {
          createClient: (_url: string, key: string) =>
            key === "test-anon"
              ? { auth: { getUser: async () => ({ data: { user: { id: "user" } }, error: null }) } }
              : service,
        };
      return integrity;
    },
    exports: {},
    Deno: {
      env: { get: (key: string) => env[key] },
      serve: (fn: typeof handler) => {
        handler = fn;
      },
    },
    Request,
    Response,
    Headers,
    AbortSignal,
    Uint8Array,
    crypto: webcrypto,
    btoa,
    console: { error: (...args: unknown[]) => logs.push(args) },
    fetch: async (input: string, init?: RequestInit) => {
      fetches.push({ input, signal: init?.signal });
      if (input.includes("image.example.test"))
        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { "content-type": "image/png" },
        });
      if (input.includes("generativelanguage.googleapis.com"))
        throw new Error("injected optional AI timeout");
      return Response.json({
        responses: [
          options.visionError
            ? { error: { code: 13 } }
            : { fullTextAnnotation: { text: "Tea $5" } },
        ],
      });
    },
  });
  return {
    request: () =>
      handler(
        new Request("https://edge.example.test", {
          method: "POST",
          headers: { authorization: "Bearer test-only" },
          body: JSON.stringify({ submissionId: submission.id }),
        }),
      ),
    updates,
    logs,
    filters,
    fetches,
    rpcCalls: () => rpcCalls,
  };
}

test("persistence RPC error or invalid result cannot report successful ingestion", async () => {
  for (const option of [
    { rpcError: true },
    { badCount: true },
    { rpcError: true, cleanupError: true },
  ]) {
    const harness = handlerHarness(option);
    const response = await harness.request();
    assert.equal(response.status, 500);
    assert.equal(harness.rpcCalls(), 1);
    assert.equal(harness.updates.at(-1)?.ocr_status, "failed");
    if (option.cleanupError) assert.equal(harness.logs.length, 2);
  }
});
test("successful transaction is the only success path", async () => {
  const harness = handlerHarness();
  const response = await harness.request();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    submissionId: "00000000-0000-0000-0000-000000000001",
    extracted: 1,
  });
  assert.equal(harness.updates.length, 1); // claim only; completion belongs to atomic RPC
});
test("image-level OCR failure preserves retryable state and never persists drafts", async () => {
  const harness = handlerHarness({ visionError: true });
  assert.equal((await harness.request()).status, 500);
  assert.equal(harness.rpcCalls(), 0);
  assert.equal(harness.updates.at(-1)?.ocr_status, "failed");
});

test("AI consent remains required before any provider request or OCR claim", async () => {
  for (const options of [{ consent: false }, { consentError: true }]) {
    const harness = handlerHarness(options);
    assert.equal((await harness.request()).status, options.consentError ? 500 : 403);
    assert.equal(harness.fetches.length, 0);
    assert.equal(harness.updates.length, 0);
    assert.equal(harness.rpcCalls(), 0);
  }
});
test("current main keeps claim fencing, timeouts, telemetry and optional AI fallback", async () => {
  const harness = handlerHarness({ llmFailure: true });
  assert.equal((await harness.request()).status, 200);
  assert.ok(harness.filters.some(([field, value]) => field === "ocr_attempts" && value === 0));
  assert.equal(harness.fetches.length, 3);
  assert.ok(harness.fetches.every(({ signal }) => signal instanceof AbortSignal));
  assert.match(harness.fetches[2].input, /gemini-3\.8-flash/);
  assert.equal(harness.logs.length, 1);
  assert.equal((harness.logs[0][2] as { stage: string }).stage, "llm_extraction");
});
