import { readWithNetworkPolicy } from "@/lib/services/networkPolicy";
import { safeAsyncStorage } from "@/store/persistStorage";

import { isValidAppVersion } from "@/features/runtime/minimumVersion";

type Platform = "ios" | "android" | "web";

export async function getMinimumAppVersion(platform: Platform, offline: boolean) {
  const { getSupabaseClient } = await import("@/lib/services/supabase/client");
  const { reportError } = await import("@/lib/monitoring/reportError");
  const key = `hungry-runtime-minimum-${platform}`;
  const cached = await safeAsyncStorage.getItem(key);
  const fallback = cached && isValidAppVersion(cached) ? cached : undefined;
  const client = offline ? null : getSupabaseClient();
  if (!client) return fallback;
  try {
    const data = await readWithNetworkPolicy(async (signal) => {
      const response = await client.rpc("get_app_runtime_config").abortSignal(signal);
      if (response.error) throw response.error;
      return response.data as { platform: string; min_supported_version: string }[] | null;
    });
    const version = data?.find((row) => row.platform === platform)?.min_supported_version;
    if (!version || !isValidAppVersion(version)) return fallback;
    await safeAsyncStorage.setItem(key, version);
    return version;
  } catch (error) {
    reportError(error, { area: "minimum_app_version" });
    return fallback;
  }
}
