import { Platform } from "react-native";

import { FEATURE_FLAGS } from "@/constants/featureFlags";
import type { AuthProvider } from "./authCopy";

/**
 * The sign-in providers to show on this device, in button order.
 *
 * Apple follows `oauthProvidersEnabled` (not in production yet). Google follows
 * `googleSignInEnabled`. On iPhone Google shows only when Apple shows too: the App Store
 * requires Sign in with Apple next to any other third-party sign-in (rule 4.8), so until Apple
 * is on, iOS offers email only, unless a testing build sets `googleOnIosWithoutApple`. A provider that is not configured is not rendered,
 * so no button can fail.
 */
export function getEnabledAuthProviders(
  platform: string = Platform.OS,
  flags: Pick<typeof FEATURE_FLAGS, "oauthProvidersEnabled" | "googleSignInEnabled"> &
    Partial<Pick<typeof FEATURE_FLAGS, "googleOnIosWithoutApple">> = FEATURE_FLAGS,
): AuthProvider[] {
  const providers: AuthProvider[] = [];
  if (flags.oauthProvidersEnabled) providers.push("apple");
  const iosAllowsGoogle = flags.oauthProvidersEnabled || flags.googleOnIosWithoutApple === true;
  if (flags.googleSignInEnabled && (platform !== "ios" || iosAllowsGoogle)) {
    providers.push("google");
  }
  return providers;
}
