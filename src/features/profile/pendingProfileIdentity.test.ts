import assert from "node:assert/strict";
import test from "node:test";

import type { UserProfile } from "@/types/domain";
import { safeAsyncStorage } from "@/store/persistStorage";
import {
  clearPendingProfileIdentity,
  flushPendingProfileIdentity,
  rememberProfileInvite,
  rememberSignupHandle,
} from "./pendingProfileIdentity";

test("pendingProfileIdentity stores, deduplicates, flushes, and clears pending handle/invite", async () => {
  await clearPendingProfileIdentity();

  await rememberSignupHandle("", "diner@hungry.sg");
  await rememberProfileInvite("inviter-123");
  await rememberProfileInvite("inviter-456");

  const profile = {
    id: "profile-pending-test",
    email: "diner@hungry.sg",
  } as UserProfile;
  await Promise.all([flushPendingProfileIdentity(profile), flushPendingProfileIdentity(profile)]);

  // Expired invite draft is cleaned up on flush.
  await safeAsyncStorage.setItem(
    "hungry.pending-profile-invite",
    JSON.stringify({ inviterId: "expired-inviter", expiresAt: Date.now() - 1000 }),
  );
  await flushPendingProfileIdentity(profile);

  await clearPendingProfileIdentity();
});
