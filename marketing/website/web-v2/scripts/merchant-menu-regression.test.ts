import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { MERCHANT_CSRF_COOKIE, MERCHANT_CSRF_HEADER } from "../src/lib/merchantPortal/csrf";

function merchantRequest(path: string, method: string, body: object) {
  return new NextRequest(`https://hungry.example.test${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Origin: "https://hungry.example.test",
      Cookie: `hungry_merchant_access_token=fixture-token; ${MERCHANT_CSRF_COOKIE}=fixture-csrf`,
      [MERCHANT_CSRF_HEADER]: "fixture-csrf",
    },
    body: JSON.stringify(body),
  });
}

test("menu retries deduplicate dishes and repair audit after a post-commit failure", async (context) => {
  const savedFetch = globalThis.fetch;
  context.after(() => { globalThis.fetch = savedFetch; });
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
  const dishes = new Map<string, Record<string, unknown>>();
  const audits = new Set<string>();
  const auditAttempts = new Set<string>();
  let failOverview = false;
  let failAudit = true;
  let mergeFlags: string[] | null = null;
  let expectedTimestamp = "2026-01-02T00:00:00Z";
  let verificationStatus = "verified";
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://database.example.test");
    if (url.pathname === "/auth/v1/user") {
      if (failOverview) {
        failOverview = false;
        return new Response("Fixture temporarily unavailable", { status: 503 });
      }
      return Response.json({ id: "fixture-user" });
    }
    if (url.pathname === "/rest/v1/merchant_accounts") return Response.json([{ id: "fixture-account" }]);
    if (url.pathname === "/rest/v1/merchant_outlets") {
      return Response.json([{ id: "fixture-outlet", building_id: "fixture-building", venue_id: "fixture-venue" }]);
    }
    if (url.pathname === "/rest/v1/merchant_verifications") {
      assert.equal(init?.method, "GET");
      return Response.json([{ status: verificationStatus }]);
    }
    if (url.pathname === "/rest/v1/reviews" ||
        url.pathname === "/rest/v1/merchant_dish_view_events") return Response.json([]);
    if (url.pathname === "/rest/v1/dishes") {
      if (init?.method === "POST") {
        const dish = JSON.parse(String(init.body));
        const { id } = dish;
        assert.match(new Headers(init.headers).get("Prefer") ?? "", /resolution=ignore-duplicates/);
        if (dishes.has(id)) return Response.json([]);
        dishes.set(id, dish);
        return Response.json([{ id }], { status: 201 });
      }
      if (init?.method === "PATCH") {
        assert.equal(url.searchParams.get("venue_id"), "eq.fixture-venue");
        if (url.searchParams.get("updated_at") !== `eq.${expectedTimestamp}`) return Response.json([]);
        mergeFlags = JSON.parse(String(init.body)).availability_flags;
        return Response.json([{ id: "fixture-dish" }]);
      }
      if (url.searchParams.get("select") === "availability_flags,updated_at") {
        return Response.json([{ availability_flags: ["sold_out", "seasonal"], updated_at: "2026-01-02T00:00:00Z" }]);
      }
      const dish = dishes.get(url.searchParams.get("id")?.slice(3) ?? "");
      if (dish) return Response.json([dish]);
      return Response.json([]);
    }
    if (url.pathname === "/rest/v1/merchant_audit_logs") {
      const { id } = JSON.parse(String(init?.body));
      if (!id) return new Response(null, { status: 201 });
      assert.match(new Headers(init?.headers).get("Prefer") ?? "", /resolution=ignore-duplicates/);
      auditAttempts.add(id);
      if (failAudit) {
        failAudit = false;
        failOverview = true;
        return new Response("Audit fixture temporarily unavailable", { status: 503 });
      }
      audits.add(id);
      return new Response(null, { status: 201 });
    }
    throw new Error(`Unexpected fixture path ${url.pathname}`);
  };

  const { POST: addDish } = await import("../src/app/api/merchant/menu/route");
  const payload = { requestId: "950bed0b-3d64-4f59-b5fa-d17c230f9dbb", name: "Fixture rice", price: "S$5" };
  const first = await addDish(merchantRequest("/api/merchant/menu", "POST", payload));
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.auditPending, true);
  assert.equal(firstBody.refreshRequired, true);
  assert.equal(dishes.size, 1);
  assert.equal(audits.size, 0);

  const retry = await addDish(merchantRequest("/api/merchant/menu", "POST", payload));
  assert.equal(retry.status, 200);
  const retryBody = await retry.json();
  assert.equal(retryBody.dishId, firstBody.dishId);
  assert.equal(retryBody.auditPending, false);
  assert.equal(dishes.size, 1);
  assert.equal(auditAttempts.size, 1);
  assert.equal(audits.size, 1);
  const mismatched = await addDish(merchantRequest("/api/merchant/menu", "POST", { ...payload, name: "Different fixture" }));
  assert.equal(mismatched.status, 409);
  assert.equal(dishes.size, 1);
  assert.equal(audits.size, 1);

  const { PATCH: editDish } = await import("../src/app/api/merchant/menu/[dishId]/route");
  const edit = () => editDish(merchantRequest("/api/merchant/menu/fixture-dish", "PATCH", {
    isFeatured: true,
  }), { params: Promise.resolve({ dishId: "fixture-dish" }) });
  assert.equal((await edit()).status, 200);
  assert.deepEqual(mergeFlags, ["sold_out", "seasonal", "featured"]);
  expectedTimestamp = "2026-01-03T00:00:00Z";
  assert.equal((await edit()).status, 409);

  const { POST: submitVerification } = await import("../src/app/api/merchant/verification/route");
  const submitWithoutEvidence = () => submitVerification(merchantRequest("/api/merchant/verification", "POST", {
    method: "licence_upload",
  }));
  assert.equal((await submitWithoutEvidence()).status, 409);
  verificationStatus = "not_started";
  assert.equal((await submitWithoutEvidence()).status, 503);
});
