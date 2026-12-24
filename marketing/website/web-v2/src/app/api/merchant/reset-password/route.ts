import { NextRequest, NextResponse } from "next/server";

import { clientRequestKey, jsonError, requireRateLimit } from "@/lib/security/api";
import { getStringField, readJsonObject, validationErrorResponse } from "@/lib/security/validation";
import { exchangePasswordRecoveryCode, updateRecoveredPassword } from "@/lib/supabase/server";
import { getMerchantPortalOverview } from "@/lib/supabase/websiteData";
import { requireMerchantJsonRequest, requireMerchantSameOriginRequest } from "../_session";

const cookieName = "hungry_merchant_recovery_verifier";
const codeCookieName = "hungry_merchant_recovery_code";
const resetApiPath = "/api/merchant/reset-password";
// Matches the path forgot-password sets the verifier cookie on.
const verifierPath = "/api/merchant";

export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/merchant/reset-password", request.nextUrl.origin));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  const candidate = request.nextUrl.searchParams.get("code") ?? "";
  const code = /^[A-Za-z0-9_-]{1,256}$/.test(candidate) ? candidate : "";
  response.cookies.set(codeCookieName, code, {
    httpOnly: true,
    maxAge: code ? 300 : 0,
    path: resetApiPath,
    sameSite: "strict",
    secure: request.nextUrl.protocol === "https:",
  });
  return response;
}

export async function POST(request: NextRequest) {
  const blocked = requireMerchantSameOriginRequest(request) ?? requireMerchantJsonRequest(request);
  if (blocked) return blocked;
  const rateLimited = await requireRateLimit(request, {
    key: clientRequestKey(request, "merchant-reset-password"),
    limit: 5,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const verifier = request.cookies.get(cookieName)?.value;
  const code = request.cookies.get(codeCookieName)?.value;
  if (!verifier || !code) return jsonError("Open the reset link in the browser where you requested it.", 400);
  try {
    const body = await readJsonObject(request);
    const password = getStringField(body, "password", {
      min: 8, max: 1024, required: true, transform: "none",
    })!;
    const accessToken = await exchangePasswordRecoveryCode(code, verifier);
    await getMerchantPortalOverview(accessToken);
    await updateRecoveredPassword(accessToken, password);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(cookieName, "", { maxAge: 0, path: verifierPath });
    response.cookies.set(codeCookieName, "", { maxAge: 0, path: resetApiPath });
    return response;
  } catch (error) {
    return validationErrorResponse(error) ??
      jsonError("Unable to update your password. Request a new reset link and try again.", 400);
  }
}
