import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { clientRequestKey, jsonError, requireRateLimit } from "@/lib/security/api";
import { getStringField, readJsonObject, validationErrorResponse } from "@/lib/security/validation";
import { sendPasswordResetEmail } from "@/lib/supabase/server";
import { requireMerchantJsonRequest, requireMerchantSameOriginRequest } from "../_session";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The reset route reads this verifier back when the emailed link returns (PKCE), so a link opened in
// another browser, or by someone who only has the email, cannot set a password.
const RECOVERY_VERIFIER_COOKIE = "hungry_merchant_recovery_verifier";
const RESET_API_PATH = "/api/merchant/reset-password";
// Covers this route and the reset route, so a verifier already issued to this browser can be reused.
const RECOVERY_VERIFIER_PATH = "/api/merchant";
// base64url of 48 random bytes, the only form this route issues.
const RECOVERY_VERIFIER_PATTERN = /^[A-Za-z0-9_-]{64}$/;
const SENT_MESSAGE = "If this email has portal access, reset instructions will arrive shortly.";

function withRecoveryVerifier(request: NextRequest, verifier: string) {
  const response = NextResponse.json({ ok: true, message: SENT_MESSAGE });
  response.cookies.set(RECOVERY_VERIFIER_COOKIE, verifier, {
    httpOnly: true,
    maxAge: 3600,
    path: RECOVERY_VERIFIER_PATH,
    // Only same-site POSTs from the merchant pages send it back.
    sameSite: "strict",
    secure: request.nextUrl.protocol === "https:",
  });
  return response;
}

export async function POST(request: NextRequest) {
  const blockedOrigin = requireMerchantSameOriginRequest(request);
  if (blockedOrigin) return blockedOrigin;
  const blockedContentType = requireMerchantJsonRequest(request);
  if (blockedContentType) return blockedContentType;

  const rateLimited = await requireRateLimit(request, {
    key: clientRequestKey(request, "merchant-forgot-password"),
    limit: 5,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const body = await readJsonObject(request);
    const email = getStringField(body, "email", { max: 254, required: true, transform: "lower-trim" }) ?? "";

    if (!EMAIL_REGEX.test(email)) {
      return jsonError("Enter a valid email address.", 400);
    }

    // Chosen before the upstream call so that success and failure answer alike. Reusing it keeps an
    // earlier emailed link working.
    const existing = request.cookies.get(RECOVERY_VERIFIER_COOKIE)?.value;
    const verifier = existing && RECOVERY_VERIFIER_PATTERN.test(existing)
      ? existing
      : randomBytes(48).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    try {
      await sendPasswordResetEmail(email, `${request.nextUrl.origin}${RESET_API_PATH}`, challenge);
    } catch (error) {
      if (error instanceof Error && error.message.includes("not configured")) throw error;
      console.error("Merchant password reset request failed", error);
    }

    return withRecoveryVerifier(request, verifier);
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;

    if (error instanceof Error && error.message.includes("not configured")) {
      return jsonError("Merchant password reset is not configured.", 503);
    }

    return NextResponse.json({
      ok: true,
      message: "If this email has portal access, reset instructions will arrive shortly.",
    });
  }
}
