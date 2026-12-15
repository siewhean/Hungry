import { NextRequest, NextResponse } from "next/server";

import { clientRequestKey, jsonError, requireRateLimit } from "@/lib/security/api";
import { getStringField, readJsonObject, validationErrorResponse } from "@/lib/security/validation";
import { recordConsoleAuditEvent } from "@/lib/supabase/consoleData";
import {
  DishDraftConflictError,
  DishDraftInvalidError,
  isDishDraftId,
  reviewDishDraft,
  type DishDraftAction,
} from "@/lib/supabase/dishDrafts";
import {
  isConsoleAuthResponse,
  requireConsoleApiAccess,
  requireConsoleMutationProtection,
  requireConsoleRole,
} from "../../_auth";

type RouteContext = {
  params: Promise<{ draftId: string }>;
};

const allowedActions = new Set<DishDraftAction>(["publish", "reject"]);

/** Ops publish one menu photo draft as a dish, or reject it. */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireConsoleApiAccess(request);
  if (isConsoleAuthResponse(auth)) return auth;
  const roleBlocked = requireConsoleRole(auth, "ops");
  if (roleBlocked) return roleBlocked;
  const blocked = requireConsoleMutationProtection(request);
  if (blocked) return blocked;
  const rateLimited = await requireRateLimit(request, {
    key: clientRequestKey(request, "console-dish-draft"),
    limit: 60,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  try {
    const { draftId } = await context.params;
    if (!isDishDraftId(draftId)) {
      return jsonError("Invalid draft ID.", 400);
    }

    const body = await readJsonObject(request);
    const action = getStringField(body, "action", { max: 20 }) as DishDraftAction | undefined;
    if (!action || !allowedActions.has(action)) {
      return jsonError("Unsupported draft action.", 400);
    }

    const result = await reviewDishDraft(auth, draftId, action, (input) => recordConsoleAuditEvent(auth, input));
    return NextResponse.json({ ok: true, result });
  } catch (error) {
    const validationResponse = validationErrorResponse(error);
    if (validationResponse) return validationResponse;
    if (error instanceof DishDraftConflictError) return jsonError(error.message, 409);
    if (error instanceof DishDraftInvalidError) return jsonError(error.message, 400);
    console.error("Console dish draft review failed", error);
    return jsonError("Unable to update this draft.", 500);
  }
}
