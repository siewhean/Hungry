import type { SupabaseClient } from "@supabase/supabase-js";

import { createPolicyFetch } from "@/lib/services/networkPolicy";
import { supabaseAuthStorage } from "./authStorage";
import { installPkceCryptoPolyfill } from "./pkceCryptoPolyfill";

export type HungryDataSource = "mock" | "supabase" | "excel";
export type HungryAppEnvironment = "development" | "staging" | "production";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? "";
const SUPABASE_ANON_KEY =
  (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
    process.env.EXPO_PUBLIC_SUPABASE_KEY?.trim()) ??
  "";
let configuredDataSourceOverride: HungryDataSource | null = null;
let cachedClient: SupabaseClient | null | undefined;
let guestClient: SupabaseClient | undefined;

export function getAppEnvironment(): HungryAppEnvironment {
  const explicit = process.env.EXPO_PUBLIC_APP_ENV?.trim().toLowerCase();
  if (explicit === "staging" || explicit === "production" || explicit === "development") {
    return explicit;
  }
  // EAS profiles set EXPO_PUBLIC_APP_ENV explicitly. A compiled non-development
  // bundle without that value must fail closed as a released build rather than
  // inheriting development/mock provider behavior.
  if (typeof __DEV__ !== "undefined" && !__DEV__) return "production";
  return "development";
}

export function isReleasedBuild(): boolean {
  const environment = getAppEnvironment();
  return environment === "staging" || environment === "production";
}

/**
 * Released builds require Supabase for authentication and every shared write.
 * Their bundles also leave out the Excel catalog (metro.config.js), so a failed read shows a
 * retryable error rather than an offline copy.
 */
export function getReleasedSupabaseConfigurationError(): string | null {
  if (!isReleasedBuild() || isSupabaseConfigured()) return null;
  return "This Hungry build is missing its secure account-service configuration.";
}

export function getConfiguredDataSource(): HungryDataSource {
  if (isReleasedBuild()) return "supabase";
  if (configuredDataSourceOverride) return configuredDataSourceOverride;

  const e2eSource = process.env.EXPO_PUBLIC_HUNGRY_E2E_DATA_SOURCE?.trim().toLowerCase();
  const privateSource = process.env.HUNGRY_DATA_SOURCE?.trim().toLowerCase();
  const publicSource = process.env.EXPO_PUBLIC_HUNGRY_DATA_SOURCE?.trim().toLowerCase();
  const explicit = e2eSource || privateSource || publicSource;
  if (explicit === "supabase" || explicit === "excel" || explicit === "mock") return explicit;

  return isSupabaseConfigured() ? "supabase" : "excel";
}

export function setConfiguredDataSource(override?: HungryDataSource): void {
  configuredDataSourceOverride = override ?? null;
}

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.length > 0 && SUPABASE_ANON_KEY.length > 0;
}

export function getSupabaseClient(): SupabaseClient | null {
  installPkceCryptoPolyfill();
  if (cachedClient !== undefined) return cachedClient;
  if (!isSupabaseConfigured()) {
    cachedClient = null;
    return cachedClient;
  }
  const { createClient } =
    require("@supabase/supabase-js") as typeof import("@supabase/supabase-js");
  cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { fetch: createPolicyFetch(globalThis.fetch.bind(globalThis)) },
    auth: {
      storage: supabaseAuthStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: "pkce",
    },
  });
  return cachedClient;
}

export function getGuestSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (guestClient) return guestClient;
  const { createClient } =
    require("@supabase/supabase-js") as typeof import("@supabase/supabase-js");
  guestClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { fetch: createPolicyFetch(globalThis.fetch.bind(globalThis)) },
    auth: {
      storageKey: "hungry-guest-public-api",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  return guestClient;
}

/** Bind a deferred write to the session that authorized it. */
export async function getSupabaseClientForOwner(ownerId: string): Promise<SupabaseClient | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client.auth.getSession();
  if (error || data.session?.user.id !== ownerId) return null;
  const token = data.session.access_token;
  const { createClient } =
    require("@supabase/supabase-js") as typeof import("@supabase/supabase-js");
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    accessToken: async () => token,
    global: { fetch: createPolicyFetch(globalThis.fetch.bind(globalThis)) },
  });
}
