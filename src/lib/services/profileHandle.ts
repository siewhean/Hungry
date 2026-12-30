import { WEB_BASE_URL } from "@/constants/links";
import { getSupabaseClient } from "@/lib/services/supabase/client";

const reservedHandles = new Set([
  "admin",
  "administrator",
  "api",
  "apple",
  "guest",
  "help",
  "hungry",
  "invite",
  "login",
  "logout",
  "moderator",
  "official",
  "profile",
  "root",
  "settings",
  "signup",
  "support",
  "system",
  "usehungry",
  "www",
]);

export function normalizeProfileHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

/** Names kept for Hungry itself; the spelling is fine, so the message must say why. */
export function isReservedProfileHandle(value: string): boolean {
  return reservedHandles.has(normalizeProfileHandle(value));
}

export function isValidProfileHandle(value: string): boolean {
  const handle = normalizeProfileHandle(value);
  return /^[a-z0-9_]{3,24}$/.test(handle) && !isReservedProfileHandle(handle);
}

export function suggestProfileHandle(displayName: string): string {
  const suggestion = displayName
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return isValidProfileHandle(suggestion) ? suggestion : "";
}

export interface PublicHandleProfile {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
}

export async function findPublicProfileByHandle(
  handle: string,
): Promise<PublicHandleProfile | null> {
  if (!isValidProfileHandle(handle)) return null;
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .rpc("find_public_profile_by_handle", { p_handle: normalizeProfileHandle(handle) })
    .maybeSingle<{
      id: string;
      handle: string;
      display_name: string | null;
      avatar_url: string | null;
    }>();
  if (error) throw error;
  return data
    ? {
        id: data.id,
        handle: data.handle,
        displayName: data.display_name || `@${data.handle}`,
        avatarUrl: data.avatar_url,
      }
    : null;
}

export async function getOwnProfileHandle(userId: string): Promise<string | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from("user_profiles")
    .select("handle")
    .eq("id", userId)
    .maybeSingle<{ handle: string | null }>();
  if (error) throw error;
  return data?.handle ?? null;
}

export type HandleClaimResult =
  | "saved"
  | "handle_taken"
  | "invalid_handle"
  | "rename_cooldown"
  | "profile_missing"
  | "signup_closed";

export async function claimProfileHandle(
  handle: string,
  onSignup = false,
): Promise<HandleClaimResult> {
  if (!isValidProfileHandle(handle)) return "invalid_handle";
  const client = getSupabaseClient();
  if (!client) return "profile_missing";
  const { data, error } = await client.rpc("claim_profile_handle", {
    p_handle: normalizeProfileHandle(handle),
    p_on_signup: onSignup,
  });
  if (error) throw error;
  if (
    data === "saved" ||
    data === "handle_taken" ||
    data === "invalid_handle" ||
    data === "rename_cooldown" ||
    data === "profile_missing" ||
    data === "signup_closed"
  )
    return data;
  throw new Error("Invalid profile handle response.");
}

export function profileHandleError(result: Exclude<HandleClaimResult, "saved">): string {
  if (result === "handle_taken") return "That handle is taken. Try adding a letter or number.";
  if (result === "invalid_handle") return "Choose 3 to 24 letters, numbers or underscores.";
  if (result === "rename_cooldown")
    return "You can change your handle again 30 days after your last update.";
  return "Couldn't save your handle. Try again.";
}

export function inviteProfileUrl(handle: string): string {
  return `${WEB_BASE_URL}/i/${encodeURIComponent(normalizeProfileHandle(handle))}`;
}

export async function redeemProfileInvite(inviterId: string) {
  const client = getSupabaseClient();
  if (!client) return "profile_missing";
  const { data, error } = await client.rpc("redeem_profile_invite", { p_inviter_id: inviterId });
  if (error) throw error;
  return data as string;
}
