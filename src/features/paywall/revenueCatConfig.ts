/**
 * Pure helpers that decide whether RevenueCat may be configured on this device. Kept free of
 * native imports so they run under node --test.
 */

export interface RevenueCatKeys {
  ios?: string;
  android?: string;
}

/**
 * Reads the public RevenueCat SDK keys. Expo inlines only a literal `process.env.EXPO_PUBLIC_X`
 * in a packaged build, so the keys are read by name here rather than through a lookup.
 */
export function readRevenueCatKeysFromEnv(): RevenueCatKeys {
  return {
    ios: process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY,
    android: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY,
  };
}

/** The key for this platform, or null when there is none (web, or a key that was not set). */
export function resolveRevenueCatApiKey(platform: string, keys: RevenueCatKeys): string | null {
  const raw = platform === "ios" ? keys.ios : platform === "android" ? keys.android : undefined;
  const key = raw?.trim();
  return key ? key : null;
}

/**
 * RevenueCat is configured only on a real iOS or Android build that has a key. Web has no store,
 * and Expo Go ("storeClient") cannot load the native purchases module.
 */
export function shouldConfigureRevenueCat(input: {
  platform: string;
  executionEnvironment?: string | null;
  apiKey: string | null;
}): boolean {
  if (input.platform !== "ios" && input.platform !== "android") return false;
  if (input.executionEnvironment === "storeClient") return false;
  return Boolean(input.apiKey);
}
