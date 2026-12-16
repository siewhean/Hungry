import assert from "node:assert/strict";
import test from "node:test";
import { createPolicyFetch, RequestTimeoutError, withNetworkTimeout } from "./networkPolicy";

test("timeout aborts work that has stopped responding", async () => {
  let signal: AbortSignal | undefined;
  const task = withNetworkTimeout((current) => {
    signal = current;
    return new Promise(() => {});
  }, 1);
  await assert.rejects(task, RequestTimeoutError);
  assert.equal(signal?.aborted, true);
});

test("retries a catalog read after a transient failure and never retries a write", async () => {
  let calls = 0;
  const networkFetch = createPolicyFetch(async () => {
    calls += 1;
    if (calls === 1) throw new TypeError("Network request failed");
    return new Response("ok");
  });
  const result = await networkFetch("https://example.test/rest/v1/rpc/get_dish_detail", {
    method: "POST",
  });
  assert.equal(await result.text(), "ok");
  assert.equal(calls, 2);

  calls = 0;
  await assert.rejects(
    networkFetch("https://example.test/rest/v1/rpc/submit_review", { method: "POST" }),
  );
  assert.equal(calls, 1);
});

test("preserves multi-byte UTF-8 characters when buffering PostgREST JSON responses", async () => {
  const payload = JSON.stringify([{ name: "海南鸡丝 – Laksa" }]);
  const networkFetch = createPolicyFetch(
    async () =>
      new Response(payload, {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
  );

  const result = await networkFetch("https://example.test/rest/v1/rpc/get_dish_detail", {
    method: "POST",
  });
  assert.deepEqual(await result.json(), [{ name: "海南鸡丝 – Laksa" }]);
});

test("never sends a read again after it ran out of time or the server cancelled it", async () => {
  let calls = 0;
  const slowFetch = createPolicyFetch(async () => {
    calls += 1;
    return new Response(JSON.stringify({ code: "57014" }), { status: 500 });
  });
  const result = await slowFetch("https://example.test/rest/v1/rpc/catalog_raw_dishes_page", {
    method: "POST",
  });
  assert.equal(result.status, 500);
  assert.equal(calls, 1);

  calls = 0;
  const gatewayFetch = createPolicyFetch(async () => {
    calls += 1;
    return calls === 1 ? new Response("", { status: 503 }) : new Response("ok");
  });
  const retried = await gatewayFetch("https://example.test/rest/v1/rpc/get_dish_detail", {
    method: "POST",
  });
  assert.equal(await retried.text(), "ok");
  assert.equal(calls, 2);
});
