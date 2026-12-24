import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";

test("Redis command failures fall back to a working request limiter", async (context) => {
  const savedFetch = globalThis.fetch;
  process.env.HUNGRY_RATE_LIMIT_REDIS_REST_URL = "https://redis.example.test";
  process.env.HUNGRY_RATE_LIMIT_REDIS_REST_TOKEN = "test-token";
  context.after(() => { globalThis.fetch = savedFetch; });
  const request = new NextRequest("https://hungry.example.test");
  const { requireRateLimit } = await import("../src/lib/security/api");

  for (const [key, replies] of [
    ["increment", [{ error: "unavailable" }, { result: 0 }]],
    ["expiry", [{ result: 1 }, { error: "unavailable" }]],
  ] as const) {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://redis.example.test/pipeline");
      assert.ok(init?.signal instanceof AbortSignal);
      return Response.json(replies);
    };
    const options = { key, limit: 1, windowMs: 60000 };
    assert.equal(await requireRateLimit(request, options), null);
    assert.equal((await requireRateLimit(request, options))?.status, 429);
  }

  globalThis.fetch = async () => Response.json([{ result: 1 }, { result: 0 }]);
  const valid = { key: "valid-expiry-noop", limit: 1, windowMs: 60000 };
  assert.equal(await requireRateLimit(request, valid), null);
  assert.equal(await requireRateLimit(request, valid), null);
});
