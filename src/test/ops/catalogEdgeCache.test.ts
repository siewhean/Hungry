// Behaviour of the Cloudflare Worker that caches catalog search reads in Singapore
// (ops/cloudflare/catalog-edge-cache). Runs the real handler with an in-memory cache and a fake VM.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  CACHE_STATUS_HEADER,
  canonicalJson,
  handle,
  type Deps,
  type EdgeCache,
} from "../../../ops/cloudflare/catalog-edge-cache/worker";

const ANON = "anon-key-for-tests";
const API = "https://api.usehungry.com";

function memoryCache(): EdgeCache & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async match(request) {
      const body = store.get(request.url);
      return body === undefined ? undefined : new Response(body, { status: 200 });
    },
    async put(request, response) {
      store.set(request.url, await response.text());
    },
  };
}

function harness(answer: () => Response = () => Response.json([{ label: "Chicken Rice" }])) {
  const cache = memoryCache();
  const pending: Promise<unknown>[] = [];
  const originCalls: Request[] = [];
  const logs: string[] = [];
  const deps: Deps = {
    cache,
    fetchOrigin: async (request) => {
      originCalls.push(request);
      return answer();
    },
    waitUntil: (work) => pending.push(work),
    log: (message) => logs.push(message),
  };
  return { cache, deps, originCalls, logs, settle: () => Promise.all(pending) };
}

function rpcRequest(
  rpc: string,
  body: unknown,
  headers: Record<string, string> = {},
  method = "POST",
): Request {
  return new Request(`${API}/rest/v1/rpc/${rpc}`, {
    method,
    headers: {
      apikey: ANON,
      authorization: "Bearer user-token",
      "content-type": "application/json",
      "content-profile": "public",
      ...headers,
    },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
}

test("a repeated search is answered from the cache, and key order does not matter", async () => {
  const h = harness();
  const env = { ANON_KEY: ANON };
  const first = await handle(
    rpcRequest("catalog_suggest", { p_prefix: "ch", p_limit: 8 }),
    env,
    h.deps,
  );
  assert.equal(first.headers.get(CACHE_STATUS_HEADER), "MISS");
  assert.deepEqual(await first.json(), [{ label: "Chicken Rice" }]);
  await h.settle();

  const again = await handle(
    rpcRequest("catalog_suggest", { p_limit: 8, p_prefix: "ch" }),
    env,
    h.deps,
  );
  assert.equal(again.headers.get(CACHE_STATUS_HEADER), "HIT");
  assert.deepEqual(await again.json(), [{ label: "Chicken Rice" }]);
  assert.equal(h.originCalls.length, 1);

  const other = await handle(
    rpcRequest("catalog_suggest", { p_prefix: "la", p_limit: 8 }),
    env,
    h.deps,
  );
  assert.equal(other.headers.get(CACHE_STATUS_HEADER), "MISS");
  assert.equal(h.originCalls.length, 2);
});

test("the VM still gets the full request body on a miss", async () => {
  const h = harness();
  const body = { p_query: "chicken rice", p_lat: 1.3404, p_lng: 103.709, p_limit: 24 };
  await handle(rpcRequest("catalog_raw_dishes_page", body), { ANON_KEY: ANON }, h.deps);
  assert.deepEqual(await h.originCalls[0].json(), body);
});

test("errors, other reads, other keys and other methods are never cached", async () => {
  const env = { ANON_KEY: ANON };
  const limited = harness(() => new Response('{"message":"slow down"}', { status: 429 }));
  for (let i = 0; i < 2; i += 1) {
    const res = await handle(
      rpcRequest("catalog_raw_venues_page", { p_query: "kopi" }),
      env,
      limited.deps,
    );
    assert.equal(res.status, 429);
  }
  await limited.settle();
  assert.equal(limited.originCalls.length, 2);
  assert.equal(limited.cache.store.size, 0);

  const h = harness();
  const passThrough = [
    rpcRequest("get_dish_detail", { p_dish_id: "d1" }),
    rpcRequest("catalog_suggest", { p_prefix: "ch" }, { apikey: "someone-else" }),
    rpcRequest("catalog_suggest", { p_prefix: "ch" }, { authorization: "" }),
    rpcRequest("catalog_suggest", { p_prefix: "ch" }, { "content-profile": "app_private" }),
    rpcRequest("catalog_suggest", { p_prefix: "ch" }, { prefer: "count=exact" }),
    rpcRequest("catalog_suggest", undefined, {}, "GET"),
  ];
  for (const request of passThrough) {
    const res = await handle(request, env, h.deps);
    assert.equal(res.headers.get(CACHE_STATUS_HEADER), null);
  }
  await h.settle();
  assert.equal(h.originCalls.length, passThrough.length);
  assert.equal(h.cache.store.size, 0);

  // Without the anon key configured nothing is cached.
  const unset = harness();
  await handle(rpcRequest("catalog_suggest", { p_prefix: "ch" }), {}, unset.deps);
  await unset.settle();
  assert.equal(unset.cache.store.size, 0);
});

test("a body that is not JSON, or a broken cache, falls through to the VM and is logged", async () => {
  const env = { ANON_KEY: ANON };
  const h = harness();
  const bad = new Request(`${API}/rest/v1/rpc/catalog_suggest`, {
    method: "POST",
    headers: { apikey: ANON, authorization: "Bearer t", "content-type": "application/json" },
    body: "{not json",
  });
  const res = await handle(bad, env, h.deps);
  assert.equal(res.status, 200);
  assert.equal(h.originCalls.length, 1);
  assert.equal(await h.originCalls[0].text(), "{not json");
  assert.match(h.logs[0], /lookup failed for catalog_suggest/);

  const broken = harness();
  broken.deps.cache = {
    match: async () => {
      throw new Error("cache down");
    },
    put: async () => undefined,
  };
  const fallback = await handle(
    rpcRequest("catalog_suggest", { p_prefix: "ch" }),
    env,
    broken.deps,
  );
  assert.equal(fallback.status, 200);
  assert.equal(broken.originCalls.length, 1);
  assert.equal(broken.logs.length, 1);
});

test("canonical JSON sorts keys at every level and drops undefined", () => {
  assert.equal(
    canonicalJson({ b: [{ y: 1, x: 2 }], a: "s", c: undefined }),
    '{"a":"s","b":[{"x":2,"y":1}]}',
  );
});

test("the Worker only runs on the three search reads and keeps the anon key out of git", () => {
  const dir = path.join(process.cwd(), "ops", "cloudflare", "catalog-edge-cache");
  const config = fs.readFileSync(path.join(dir, "wrangler.toml"), "utf8");
  const routes = [...config.matchAll(/pattern = "([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(routes, [
    "api.usehungry.com/rest/v1/rpc/catalog_suggest",
    "api.usehungry.com/rest/v1/rpc/catalog_raw_dishes_page",
    "api.usehungry.com/rest/v1/rpc/catalog_raw_venues_page",
  ]);
  assert.match(config, /workers_dev = false/);
  for (const file of ["wrangler.toml", "worker.ts", "README.md"]) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, file), "utf8"), /eyJ[A-Za-z0-9_-]{20,}/);
  }
});

test("personalized catalog requests with p_user_vector or p_exclude_dish_ids bypass the shared cache", async () => {
  const env = { ANON_KEY: ANON };
  const h = harness();
  const withVector = await handle(
    rpcRequest("catalog_raw_dishes_page", {
      p_query: "laksa",
      p_user_vector: [0.2, 0.9, 0.1, 0.4, 0.8, 0.7],
    }),
    env,
    h.deps,
  );
  assert.equal(withVector.headers.get(CACHE_STATUS_HEADER), "BYPASS");

  const withExcludes = await handle(
    rpcRequest("catalog_raw_dishes_page", {
      p_query: "laksa",
      p_exclude_dish_ids: ["dish-1"],
    }),
    env,
    h.deps,
  );
  assert.equal(withExcludes.headers.get(CACHE_STATUS_HEADER), "BYPASS");

  await h.settle();
  assert.equal(h.originCalls.length, 2);
  assert.equal(h.cache.store.size, 0);
});
