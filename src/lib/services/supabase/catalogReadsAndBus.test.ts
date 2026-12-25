import assert from "node:assert/strict";
import test from "node:test";

import {
  CatalogReadError,
  catalogProjectHost,
  catalogReadOutcome,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "./catalogReads";
import {
  publishCatalogInvalidation,
  registerCatalogCacheInvalidator,
  resetCatalogInvalidationBusForTests,
  startCatalogPublicationSync,
  subscribeToCatalogInvalidation,
  syncCatalogPublicationVersion,
} from "./catalogInvalidationBus";

test("catalogReadOutcome classifies auth, rate-limit, timeout, server, cancelled, network, and contract errors", () => {
  assert.equal(catalogReadOutcome(new CatalogReadError("denied", "auth", 401, "42501")), "auth");
  assert.equal(catalogReadOutcome({ status: 403 }), "auth");
  assert.equal(catalogReadOutcome({ code: "PGRST301" }), "auth");
  assert.equal(catalogReadOutcome({ kind: "session_invalid" }), "auth");
  assert.equal(catalogReadOutcome({ name: "AbortError" }), "cancelled");
  assert.equal(catalogReadOutcome({ status: 429 }), "rate-limit");
  assert.equal(catalogReadOutcome({ code: "PT429" }), "rate-limit");
  assert.equal(catalogReadOutcome({ message: "rate limited by policy" }), "rate-limit");
  assert.equal(catalogReadOutcome({ status: 504 }), "timeout");
  assert.equal(catalogReadOutcome({ code: "57014" }), "timeout");
  assert.equal(catalogReadOutcome({ message: "statement timeout exceeded" }), "timeout");
  assert.equal(catalogReadOutcome({ status: 502 }), "server");
  assert.equal(catalogReadOutcome({ kind: "network" }), "network");
  assert.equal(catalogReadOutcome({ message: "Failed to fetch" }), "network");
  assert.equal(catalogReadOutcome(new Error("unexpected shape")), "contract");
});

test("catalogRequestScope and requireCurrentCatalogScope enforce scope consistency", () => {
  const scope = catalogRequestScope();
  assert.equal(typeof scope, "string");
  assert.doesNotThrow(() => requireCurrentCatalogScope(scope));
  assert.throws(() => requireCurrentCatalogScope(`${scope}:stale`), CatalogReadError);
  assert.equal(
    catalogProjectHost() === undefined || typeof catalogProjectHost() === "string",
    true,
  );
});

test("catalogInvalidationBus notifies invalidators and listeners without failing on subscriber throws", () => {
  const receivedInvalidations: ({ dishIds?: string[]; venueIds?: string[] } | undefined)[] = [];
  const receivedEvents: string[] = [];

  const unsubInvalidator = registerCatalogCacheInvalidator((input) => {
    receivedInvalidations.push(input);
  });
  const unsubThrowingInvalidator = registerCatalogCacheInvalidator(() => {
    throw new Error("boom");
  });
  const unsubListener = subscribeToCatalogInvalidation((event) => {
    receivedEvents.push(event.reason);
  });
  const unsubThrowingListener = subscribeToCatalogInvalidation(() => {
    throw new Error("boom");
  });

  publishCatalogInvalidation({
    reason: "manual_revocation",
    dishIds: ["dish-1"],
    venueIds: ["venue-1"],
  });

  unsubInvalidator();
  unsubThrowingInvalidator();
  unsubListener();
  unsubThrowingListener();

  assert.deepEqual(receivedInvalidations, [{ dishIds: ["dish-1"], venueIds: ["venue-1"] }]);
  assert.deepEqual(receivedEvents, ["manual_revocation"]);
});

test("syncCatalogPublicationVersion bumps version once per increase and handles errors", async () => {
  resetCatalogInvalidationBusForTests();
  assert.equal(await syncCatalogPublicationVersion(null), false);

  const events: number[] = [];
  const unsub = subscribeToCatalogInvalidation((event) => {
    if (event.serverVersion) events.push(event.serverVersion);
  });

  let version = 5;
  const rpcClient = {
    rpc: async () => ({ data: { publication_version: version }, error: null }),
  };
  assert.equal(await syncCatalogPublicationVersion(rpcClient), false);
  version = 6;
  assert.equal(await syncCatalogPublicationVersion(rpcClient), true);
  assert.equal(await syncCatalogPublicationVersion(rpcClient), false);
  assert.equal(
    await syncCatalogPublicationVersion(rpcClient, "realtime_meta_change", {
      publication_version: 7,
    }),
    true,
  );
  assert.equal(
    await syncCatalogPublicationVersion(rpcClient, "realtime_meta_change", {
      publication_version: 7,
    }),
    false,
  );

  const errorClient = {
    rpc: async () => ({ data: null, error: { message: "rpc error" } }),
  };
  assert.equal(await syncCatalogPublicationVersion(errorClient), false);

  const stopSync = startCatalogPublicationSync();
  stopSync();
  unsub();
  resetCatalogInvalidationBusForTests();

  assert.deepEqual(events, [6, 7]);
});
