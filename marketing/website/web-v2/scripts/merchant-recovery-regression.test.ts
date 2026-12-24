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
  assert.equal(response.cookies.get(verifier.name)?.path, "/api/merchant");
  assert.equal(response.cookies.get(recoveryCode.name)?.path, "/api/merchant/reset-password");
});

test("forgot-password answers the same way whether or not the upstream call succeeds", async (context) => {
  const savedFetch = globalThis.fetch;
  const savedError = console.error;
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://database.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-publishable-key";
  context.after(() => {
    globalThis.fetch = savedFetch;
    console.error = savedError;
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey;
  });
  let upstreamStatus = 200;
  let receivedChallenge = "";
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => void logged.push(args);
  globalThis.fetch = async (_input, init) => {
    receivedChallenge = JSON.parse(String(init?.body)).code_challenge;
    return Response.json({}, { status: upstreamStatus });
  };

  const { POST: requestReset } = await import("../src/app/api/merchant/forgot-password/route");
  const ask = async (cookie?: string) => {
    const response = await requestReset(merchantRequest("/api/merchant/forgot-password", {
      email: "merchant@example.test",
    }, cookie));
    const issued = response.cookies.get("hungry_merchant_recovery_verifier");
    assert.ok(issued, "verifier cookie is always set");
    return { status: response.status, body: await response.json(), issued };
  };
  // Everything about the cookie except its random value and the clock-derived expiry.
  const attributes = (cookie: object) => ({ ...cookie, value: undefined, expires: undefined });

  const succeeded = await ask();
  upstreamStatus = 429;
  const failed = await ask();
  assert.equal(failed.status, succeeded.status);
  assert.deepEqual(failed.body, succeeded.body);
  assert.deepEqual(attributes(failed.issued), attributes(succeeded.issued));
  assert.equal(succeeded.issued.path, "/api/merchant");
  assert.equal(succeeded.issued.httpOnly, true);
  assert.equal(succeeded.issued.sameSite, "strict");
  assert.equal(succeeded.issued.secure, true);
  assert.equal(succeeded.issued.maxAge, 3600);
  assert.equal(logged.length, 1);
  assert.ok(!logged.flat().map(String).join(" ").includes("merchant@example.test"));

  upstreamStatus = 200;
  const reused = await ask(`${succeeded.issued.name}=${succeeded.issued.value}`);
  assert.equal(reused.issued.value, succeeded.issued.value);
  assert.equal(receivedChallenge, createHash("sha256").update(succeeded.issued.value).digest("base64url"));

  const replaced = await ask(`${succeeded.issued.name}=not-a-verifier`);
  assert.notEqual(replaced.issued.value, "not-a-verifier");
  assert.match(replaced.issued.value, /^[A-Za-z0-9_-]{64}$/);
});
