import { NextRequest, NextResponse } from "next/server";

import { clientRequestKey, jsonError, requireRateLimit } from "@/lib/security/api";
import { getStringField, readJsonObject, validationErrorResponse } from "@/lib/security/validation";
import { exchangePasswordRecoveryCode, updateRecoveredPassword } from "@/lib/supabase/server";
import { getMerchantPortalOverview } from "@/lib/supabase/websiteData";
import {
  RECOVERY_CODE_COOKIE,
  RECOVERY_PAGE_PATH,
  RECOVERY_VERIFIER_COOKIE,
  setRecoveryCookie,
} from "../_recovery";
import { requireMerchantJsonRequest, requireMerchantSameOriginRequest } from "../_session";

export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL(RECOVERY_PAGE_PATH, request.nextUrl.origin));
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  const candidate = request.nextUrl.searchParams.get("code") ?? "";
  const code = /^[A-Za-z0-9_-]{1,256}$/.test(candidate) ? candidate : "";
  return setRecoveryCookie(request, response, RECOVERY_CODE_COOKIE, code, code ? 300 : 0);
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

  const verifier = request.cookies.get(RECOVERY_VERIFIER_COOKIE)?.value;
  const code = request.cookies.get(RECOVERY_CODE_COOKIE)?.value;
  if (!verifier || !code) {
    return jsonError("Open the reset link in the browser where you requested it.", 400);
  }

  let response: NextResponse;
  try {
    const body = await readJsonObject(request);
    const password = getStringField(body, "password", {
      min: 8, max: 1024, required: true, transform: "none",
    })!;
    const accessToken = await exchangePasswordRecoveryCode(code, verifier);
    await getMerchantPortalOverview(accessToken);
    await updateRecoveredPassword(accessToken, password);
    response = NextResponse.json({ ok: true });
  } catch (error) {
    const validation = validationErrorResponse(error);
    if (validation) return validation;
    response = jsonError("Unable to update your password. Request a new reset link and try again.", 400);
  }

  response.headers.set("Cache-Control", "no-store");
  for (const name of [RECOVERY_VERIFIER_COOKIE, RECOVERY_CODE_COOKIE]) {
    setRecoveryCookie(request, response, name, "", 0);
  }
  return response;
}
