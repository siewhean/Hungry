import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { clientRequestKey, jsonError, requireRateLimit } from "@/lib/security/api";
import { getStringField, readJsonObject, validationErrorResponse } from "@/lib/security/validation";
import { sendPasswordResetEmail } from "@/lib/supabase/server";
import { requireMerchantJsonRequest, requireMerchantSameOriginRequest } from "../_session";

const RESET_API_PATH = "/api/merchant/reset-password";
const VERIFIER_MAX_AGE_SECONDS = 60 * 60;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The same answer whether or not the email is known, always with a verifier cookie. */
function resetRequested(request: NextRequest, verifier: string) {
  const response = NextResponse.json({
    ok: true,
    message: "If this email has portal access, reset instructions will arrive shortly.",
  });
  response.cookies.set("hungry_merchant_recovery_verifier", verifier, {
    httpOnly: true,
    maxAge: VERIFIER_MAX_AGE_SECONDS,
    path: RESET_API_PATH,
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

  const verifier = randomBytes(32).toString("base64url");
  try {
    const body = await readJsonObject(request);
    const email = getStringField(body, "email", { max: 254, required: true, transform: "lower-trim" }) ?? "";

    if (!EMAIL_REGEX.test(email)) {
      return jsonError("Enter a valid email address.", 400);
    }

    await sendPasswordResetEmail(
      email,
      `${request.nextUrl.origin}${RESET_API_PATH}`,
      createHash("sha256").update(verifier).digest("base64url"),
    );

    return resetRequested(request, verifier);
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;

    if (error instanceof Error && error.message.includes("not configured")) {
      return jsonError("Merchant password reset is not configured.", 503);
    }

    return resetRequested(request, verifier);
  }
}
