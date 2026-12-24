import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";

function merchantRequest(path: string, body: object, cookie?: string) {
  return new NextRequest(`https://hungry.example.test${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://hungry.example.test",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("merchant recovery binds the mailed code to the original browser, then updates the password", async (context) => {
  const savedFetch = globalThis.fetch;
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-publishable-key";
  context.after(() => {
    globalThis.fetch = savedFetch;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });
  let receivedChallenge = "";
  let updated = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, "https://database.example.test");
    if (url.pathname === "/auth/v1/recover") {
      assert.equal(url.searchParams.get("redirect_to"), "https://hungry.example.test/api/merchant/reset-password");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.code_challenge_method, "s256");
      receivedChallenge = body.code_challenge;
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/token") {
      assert.equal(url.searchParams.get("grant_type"), "pkce");
      const body = JSON.parse(String(init?.body));
      assert.equal(body.auth_code, "synthetic-recovery-code");
      assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"), receivedChallenge);
      return Response.json({ access_token: "synthetic-recovery-session" });
    }
    if (url.pathname === "/auth/v1/user" && init?.method === "PUT") {
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer synthetic-recovery-session");
      assert.equal(JSON.parse(String(init.body)).password, "new password for fixture");
      updated = true;
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/user") return Response.json({ id: "fixture-user" });
    if (url.pathname === "/rest/v1/merchant_accounts") return Response.json([{ id: "fixture-account" }]);
    if (url.pathname === "/rest/v1/merchant_outlets") return Response.json([{ id: "fixture-outlet" }]);
    if (url.pathname === "/rest/v1/merchant_verifications") return Response.json([]);
    if (url.pathname === "/rest/v1/merchant_dish_view_events") return Response.json([]);
    throw new Error(`Unexpected fixture path ${url.pathname}`);
  };

  const { POST: requestReset } = await import("../src/app/api/merchant/forgot-password/route");
  const { GET: openReset, POST: completeReset } = await import("../src/app/api/merchant/reset-password/route");
  const requestResponse = await requestReset(merchantRequest("/api/merchant/forgot-password", {
    email: "merchant@example.test",
  }));
  assert.equal(requestResponse.status, 200);
  const verifier = requestResponse.cookies.get("hungry_merchant_recovery_verifier");
  assert.ok(verifier?.value);
  assert.equal(verifier.httpOnly, true);
  assert.equal(verifier.sameSite, "strict");

  const callback = openReset(new NextRequest("https://hungry.example.test/api/merchant/reset-password?code=synthetic-recovery-code"));
  assert.equal(callback.headers.get("location"), "https://hungry.example.test/merchant/reset-password");
  assert.equal(callback.headers.get("referrer-policy"), "no-referrer");
  const recoveryCode = callback.cookies.get("hungry_merchant_recovery_code");
  assert.ok(recoveryCode?.httpOnly);
  const payload = { password: "new password for fixture" };
  const withoutCookie = await completeReset(merchantRequest("/api/merchant/reset-password", payload));
  assert.equal(withoutCookie.status, 400);
  assert.equal(updated, false);

  const response = await completeReset(merchantRequest("/api/merchant/reset-password", payload,
    `${verifier.name}=${verifier.value}; ${recoveryCode.name}=${recoveryCode.value}`));
  assert.equal(response.status, 200);
  assert.equal(updated, true);
  assert.equal(response.cookies.get(verifier.name)?.maxAge, 0);
});

test("a reset request the auth server refuses gives the same answer, and a bad code changes nothing", async (context) => {
  const savedFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = savedFetch;
  });
  const called: string[] = [];
  globalThis.fetch = async (input, init) => {
    called.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
    return Response.json({ message: "refused" }, { status: 400 });
  };

  const { POST: requestReset } = await import("../src/app/api/merchant/forgot-password/route");
  const { POST: completeReset } = await import("../src/app/api/merchant/reset-password/route");
  const requested = await requestReset(
    merchantRequest("/api/merchant/forgot-password", { email: "unknown@example.test" }),
  );
  assert.equal(requested.status, 200);
  const verifier = requested.cookies.get("hungry_merchant_recovery_verifier");
  assert.ok(verifier?.value);

  const response = await completeReset(
    merchantRequest(
      "/api/merchant/reset-password",
      { password: "new password for fixture" },
      `${verifier.name}=${verifier.value}; hungry_merchant_recovery_code=expired-code`,
    ),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(called, ["POST /auth/v1/recover", "POST /auth/v1/token"]);
});

test("a reset password shorter than the auth server's 10 characters is refused before any auth call", async (context) => {
  const savedFetch = globalThis.fetch;
  context.after(() => {
    globalThis.fetch = savedFetch;
  });
  const called: string[] = [];
  globalThis.fetch = async (input, init) => {
    called.push(`${init?.method ?? "GET"} ${new URL(String(input)).pathname}`);
    return Response.json({}, { status: 400 });
  };

  const { POST: completeReset } = await import("../src/app/api/merchant/reset-password/route");
  const response = await completeReset(
    merchantRequest(
      "/api/merchant/reset-password",
      { password: "ninechars" },
      "hungry_merchant_recovery_verifier=verifier; hungry_merchant_recovery_code=code",
    ),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(called, []);
});
