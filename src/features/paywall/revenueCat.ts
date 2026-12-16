import Constants from "expo-constants";
import { Platform } from "react-native";
import Purchases, { LOG_LEVEL } from "react-native-purchases";

import { reportError } from "@/lib/monitoring/reportError";
import {
  readRevenueCatKeysFromEnv,
  resolveRevenueCatApiKey,
  shouldConfigureRevenueCat,
} from "./revenueCatConfig";

let configured = false;

/**
 * Configures RevenueCat once at app start. Does nothing on web, in Expo Go, or when the build has
 * no key for this platform; the paywall then shows that purchases are unavailable instead of
 * calling an unconfigured SDK.
 */
export function configureRevenueCat(): boolean {
  if (configured) return true;
  const apiKey = resolveRevenueCatApiKey(Platform.OS, readRevenueCatKeysFromEnv());
  if (
    !shouldConfigureRevenueCat({
      platform: Platform.OS,
      executionEnvironment: Constants.executionEnvironment ?? null,
      apiKey,
    }) ||
    !apiKey
  ) {
    return false;
  }
  try {
    if (typeof __DEV__ !== "undefined" && __DEV__) {
      void Purchases.setLogLevel(LOG_LEVEL.WARN);
    }
    Purchases.configure({ apiKey });
    configured = true;
  } catch (error) {
    reportError(error, { area: "revenuecat_configure" });
  }
  return configured;
}

/** True once configureRevenueCat succeeded on this device. */
export function isRevenueCatConfigured(): boolean {
  return configured;
}
