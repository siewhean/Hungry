// Strict catalogue reads (dish page, stall page, Home feed) send a failed read once more only when
// the failure was the connection or a gateway, never when the read ran out of time.

import assert from "node:assert/strict";
import test from "node:test";

import { CatalogReadError } from "@/lib/services/catalogReads";
import { isRetryableReadFailure, RequestTimeoutError } from "@/lib/services/networkPolicy";

import {
  isRetryableStrictCatalogFailure,
  STRICT_CATALOG_RPC_TIMEOUT_MS,
} from "./supabaseRepository";

test("the phone waits a little past the server's 8 s statement timeout, not 10 s", () => {
  assert.equal(STRICT_CATALOG_RPC_TIMEOUT_MS, 8_500);
});

test("a read the phone stopped waiting for is not sent again", () => {
  assert.equal(
    isRetryableStrictCatalogFailure(
      new CatalogReadError("The catalog request timed out.", "timeout"),
    ),
    false,
  );
});

test("a statement the server cancelled (57014) is not sent again, whatever its status", () => {
  for (const status of [undefined, 500, 504]) {
    const error = new CatalogReadError("statement timeout", "timeout", status, "57014");
    assert.equal(isRetryableStrictCatalogFailure(error), false, `status ${status}`);
  }
});

test("a dropped connection and a gateway hiccup are sent once more", () => {
  const dropped = new CatalogReadError("TypeError: Network request failed", "network", 0, "");
  assert.equal(isRetryableStrictCatalogFailure(dropped), true);
  for (const status of [502, 503, 504]) {
    const error = new CatalogReadError("gateway", status === 504 ? "timeout" : "server", status);
    assert.equal(isRetryableStrictCatalogFailure(error), true, `status ${status}`);
  }
});

test("other failures (a query error, a contract break, sign-in, rate limit) are not repeated", () => {
  for (const error of [
    new CatalogReadError("boom", "server", 500, "XX000"),
    new CatalogReadError("bad shape", "contract"),
    new CatalogReadError("denied", "auth", 401),
    new CatalogReadError("slow down", "rate-limit", 429),
  ]) {
    assert.equal(isRetryableStrictCatalogFailure(error), false, error.message);
  }
});

test("the same rule as the network policy's read retry", () => {
  assert.equal(isRetryableReadFailure(new RequestTimeoutError()), false);
  assert.equal(isRetryableReadFailure({ code: "57014" }), false);
  assert.equal(isRetryableReadFailure({ status: 503 }), true);
  assert.equal(isRetryableReadFailure({ status: 500 }), false);
  assert.equal(isRetryableStrictCatalogFailure(new TypeError("Network request failed")), true);
  assert.equal(isRetryableStrictCatalogFailure(new RequestTimeoutError()), false);
});
