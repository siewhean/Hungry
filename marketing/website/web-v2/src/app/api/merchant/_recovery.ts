import { NextRequest, NextResponse } from "next/server";

export const RECOVERY_API_PATH = "/api/merchant/reset-password";
export const RECOVERY_PAGE_PATH = "/merchant/reset-password";
export const RECOVERY_VERIFIER_COOKIE = "hungry_merchant_recovery_verifier";
export const RECOVERY_CODE_COOKIE = "hungry_merchant_recovery_code";

export function setRecoveryCookie(
  request: NextRequest,
  response: NextResponse,
  name: string,
  value: string,
  maxAge: number,
) {
  response.cookies.set(name, value, {
    httpOnly: true,
    maxAge,
    path: RECOVERY_API_PATH,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production" || request.nextUrl.protocol === "https:",
  });
  return response;
}
