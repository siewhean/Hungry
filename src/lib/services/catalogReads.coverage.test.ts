import assert from "node:assert/strict";
import test from "node:test";

import { useSessionStore } from "@/store/useSessionStore";
import {
  CatalogReadError,
  catalogProjectHost,
  catalogReadOutcome,
  catalogRequestScope,
  requireCurrentCatalogScope,
} from "./catalogReads";

test("catalogReads classifies failures and invalidates scope on session transitions", () => {
  assert.equal(catalogReadOutcome(new CatalogReadError("denied", "auth", 401, "42501")), "auth");
  assert.equal(catalogReadOutcome({ status: 403 }), "auth");
  assert.equal(catalogReadOutcome({ code: "PGRST301" }), "auth");
  assert.equal(catalogReadOutcome({ kind: "session_invalid" }), "auth");
  assert.equal(catalogReadOutcome({ name: "AbortError" }), "cancelled");
  assert.equal(catalogReadOutcome({ status: 429 }), "rate-limit");
  assert.equal(catalogReadOutcome({ code: "PT429" }), "rate-limit");
  assert.equal(catalogReadOutcome({ message: "rate limited" }), "rate-limit");
  assert.equal(catalogReadOutcome({ status: 504 }), "timeout");
  assert.equal(catalogReadOutcome({ code: "57014" }), "timeout");
  assert.equal(catalogReadOutcome({ message: "statement timeout" }), "timeout");
  assert.equal(catalogReadOutcome({ status: 503 }), "server");
  assert.equal(catalogReadOutcome({ kind: "network" }), "network");
  assert.equal(catalogReadOutcome({ message: "Failed to fetch" }), "network");
  assert.equal(catalogReadOutcome(new Error("unknown")), "contract");

  assert.equal(
    catalogProjectHost() === undefined || typeof catalogProjectHost() === "string",
    true,
  );

  const scopeBefore = catalogRequestScope();
  assert.doesNotThrow(() => requireCurrentCatalogScope(scopeBefore));

  const prevAuth = useSessionStore.getState().isAuthenticated;
  useSessionStore.setState({ isAuthenticated: !prevAuth });
  assert.throws(() => requireCurrentCatalogScope(scopeBefore), CatalogReadError);
  useSessionStore.setState({ isAuthenticated: prevAuth });
});
