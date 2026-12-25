import { reportError } from "@/lib/monitoring/reportError";
import { useUIStore } from "@/store/useUIStore";
import { safeAsyncStorage } from "@/store/persistStorage";
import type { UserProfile } from "@/types/domain";
import {
  claimProfileHandle,
  profileHandleError,
  redeemProfileInvite,
} from "@/lib/services/profileHandle";

type HandleDraft = { handle: string; emailHash: string; expiresAt: number };
type InviteDraft = { inviterId: string; expiresAt: number };

const HANDLE_KEY = "hungry.pending-signup-handle";
const INVITE_KEY = "hungry.pending-profile-invite";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const inFlight = new Map<string, Promise<void>>();

async function hashEmail(email: string) {
  const { CryptoDigestAlgorithm, digestStringAsync } = await import("expo-crypto");
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, email.trim().toLowerCase());
}

async function readDraft<T extends { expiresAt: number }>(key: string): Promise<T | null> {
  const raw = await safeAsyncStorage.getItem(key);
  if (!raw) return null;
  const draft = JSON.parse(raw) as T;
  if (draft.expiresAt > Date.now()) return draft;
  await safeAsyncStorage.removeItem(key);
  return null;
}

export async function rememberSignupHandle(handle: string, email: string): Promise<void> {
  if (!handle) {
    await safeAsyncStorage.removeItem(HANDLE_KEY);
    return;
  }
  const draft: HandleDraft = {
    handle,
    emailHash: await hashEmail(email),
    expiresAt: Date.now() + MAX_AGE_MS,
  };
  await safeAsyncStorage.setItem(HANDLE_KEY, JSON.stringify(draft));
}

export async function rememberProfileInvite(inviterId: string): Promise<void> {
  const stored = await readDraft<InviteDraft>(INVITE_KEY);
  if (stored) return;
  const draft: InviteDraft = { inviterId, expiresAt: Date.now() + MAX_AGE_MS };
  await safeAsyncStorage.setItem(INVITE_KEY, JSON.stringify(draft));
}

export async function clearPendingProfileIdentity(): Promise<void> {
  await Promise.all([
    safeAsyncStorage.removeItem(HANDLE_KEY),
    safeAsyncStorage.removeItem(INVITE_KEY),
  ]);
}

async function flushHandle(profile: UserProfile) {
  const draft = await readDraft<HandleDraft>(HANDLE_KEY);
  if (!draft || !profile.email || draft.emailHash !== (await hashEmail(profile.email))) return;
  const result = await claimProfileHandle(draft.handle, true);
  if (result === "profile_missing") return;
  await safeAsyncStorage.removeItem(HANDLE_KEY);
  if (result !== "saved" && result !== "signup_closed") {
    useUIStore.getState().showToast({
      message: `${profileHandleError(result)} You can choose one in Edit profile.`,
      tone: "warning",
    });
  }
}

async function flushInvite() {
  const draft = await readDraft<InviteDraft>(INVITE_KEY);
  if (!draft) return;
  const result = await redeemProfileInvite(draft.inviterId);
  if (result !== "profile_missing") await safeAsyncStorage.removeItem(INVITE_KEY);
}

export function flushPendingProfileIdentity(profile: UserProfile): Promise<void> {
  const current = inFlight.get(profile.id);
  if (current) return current;
  const task = Promise.allSettled([flushHandle(profile), flushInvite()])
    .then((results) => {
      for (const result of results) {
        if (result.status === "rejected") {
          reportError(result.reason, { area: "profile_identity_signup" });
        }
      }
    })
    .finally(() => inFlight.delete(profile.id));
  inFlight.set(profile.id, task);
  return task;
}
