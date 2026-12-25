import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import { StatusBar } from "expo-status-bar";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";

import { AppText, ChoiceSheetHost } from "@/components/ui";
import { useHungryTheme } from "@/theme";
import { useAppBootstrap } from "@/hooks/useAppBootstrap";
import { RootNavigator } from "@/app/navigation/RootNavigator";
import { isOlderAppVersion } from "@/features/runtime/minimumVersion";
import { getMinimumAppVersion } from "@/lib/services/runtimeConfig";
import { isGuestShareUrl } from "@/app/navigation/linking";
import { PreAuthNavigator } from "@/app/navigation/PreAuthNavigator";
import { getReleasedSupabaseConfigurationError } from "@/lib/services/supabase/client";
import { isE2eDeveloperLauncherRequested } from "@/lib/runtime/e2eDeveloperLauncher";
import { flushMutationOutbox, useMutationOutboxStore } from "@/store/useMutationOutboxStore";
import { useUIStore } from "@/store/useUIStore";
import { useSessionStore } from "@/store/useSessionStore";
import { SignInPromptSheet } from "@/features/auth/SignInPromptSheet";
import { SafetyActionsSheet } from "@/features/safety/SafetyActionsSheet";
import { reportError } from "@/lib/monitoring/reportError";
import { registerForStallAlerts } from "@/lib/notifications/push";
import { subscribePushTokenSync } from "@/lib/notifications/pushTokenSync";
import { AiSearchConsentPrompt } from "@/features/privacy/AiSearchConsentPrompt";
import { AnalyticsConsentPrompt } from "@/features/privacy/AnalyticsConsentPrompt";
import { enforcePreConsentAnalytics, subscribeConsentSync } from "@/features/privacy/consent";

const APP_SHELL_FONT_GRACE_MS = 900;

export function AppBody() {
  const isBootstrapReady = useAppBootstrap();
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const isAuthReady = useSessionStore((state) => state.isAuthReady);
  const passwordRecoveryInProgress = useSessionStore((state) => state.passwordRecoveryInProgress);
  const ownerId = useSessionStore((state) => state.authenticatedUserId);
  const isOffline = useUIStore((state) => state.isOffline);
  const [minimumVersion, setMinimumVersion] = useState<string>();
  useEffect(() => {
    const platform = Platform.OS;
    if (platform !== "ios" && platform !== "android" && platform !== "web") return;
    let active = true;
    void getMinimumAppVersion(platform, isOffline)
      .then((version) => {
        if (active && version) setMinimumVersion(version);
      })
      .catch((error: unknown) => reportError(error, { area: "runtime_config_cache" }));
    return () => {
      active = false;
    };
  }, [isOffline]);

  useEffect(() => {
    if (!isAuthReady || !isAuthenticated || !ownerId || isOffline) return;
    const flush = () => void flushMutationOutbox(ownerId);
    if (useMutationOutboxStore.persist.hasHydrated()) flush();
    return useMutationOutboxStore.persist.onFinishHydration(flush);
  }, [isAuthReady, isAuthenticated, ownerId, isOffline]);

  const { colorScheme, theme, palette, spacing, fontsLoaded } = useHungryTheme();
  const [fontGraceReached, setFontGraceReached] = useState(false);
  const configurationError = getReleasedSupabaseConfigurationError();
  const isE2eDeveloperLauncherAvailable = isE2eDeveloperLauncherRequested();
  const isGuestBrowsing = useSessionStore((state) => state.isGuestBrowsing);
  const [initialLinkChecked, setInitialLinkChecked] = useState(false);
  const wantsRootNavigator = isAuthenticated || isGuestBrowsing || isE2eDeveloperLauncherAvailable;
  useEffect(() => {
    let active = true;
    const openGuestLink = (url: string | null) => {
      const session = useSessionStore.getState();
      if (
        active &&
        !session.isAuthenticated &&
        !session.isGuestBrowsing &&
        url &&
        isGuestShareUrl(url)
      ) {
        session.startGuestBrowsing(url);
      }
    };
    const subscription = Linking.addEventListener("url", ({ url }) => openGuestLink(url));
    void Linking.getInitialURL()
      .then(openGuestLink)
      .catch((error: unknown) => reportError(error, { area: "guest_initial_link" }))
      .finally(() => {
        if (active) setInitialLinkChecked(true);
      });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  // A password-recovery code exchange signs the user in before the new password
  // is saved. Hold whichever navigator is mounted until recovery finishes so the
  // reset form (and its success screen) is not unmounted by the auth swap.
  const mountedNavigatorIsRoot = useRef(wantsRootNavigator);
  if (!passwordRecoveryInProgress) mountedNavigatorIsRoot.current = wantsRootNavigator;
  const showRootNavigator = passwordRecoveryInProgress
    ? mountedNavigatorIsRoot.current
    : wantsRootNavigator;

  // Sign-out unbinds this phone's push token; bind it again on the next sign-in
  // (only when notifications are already allowed, never with a prompt).
  useEffect(
    () =>
      subscribePushTokenSync(
        () => registerForStallAlerts({ askPermission: false }),
        (error) => reportError(error, { area: "push_token_sync" }),
      ),
    [],
  );

  // No analytics until the one-time question is answered; the account's privacy choices
  // (analytics, AI search) follow the person to this phone.
  useEffect(() => enforcePreConsentAnalytics(), []);
  useEffect(
    () => subscribeConsentSync((error) => reportError(error, { area: "consent_sync" })),
    [],
  );

  useEffect(() => {
    if (fontsLoaded) {
      setFontGraceReached(false);
      return;
    }

    const timeout = setTimeout(() => setFontGraceReached(true), APP_SHELL_FONT_GRACE_MS);
    return () => clearTimeout(timeout);
  }, [fontsLoaded]);

  const centeredMessage = (title: string, body?: string) => (
    <View
      style={{
        flex: 1,
        backgroundColor: palette.bg,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing[3],
        paddingHorizontal: spacing[6],
      }}
    >
      <AppText variant="h3" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      {body ? (
        <AppText tone="secondary" style={{ textAlign: "center" }}>
          {body}
        </AppText>
      ) : null}
    </View>
  );

  // While fonts and the stored session load there is nothing to read yet: show the plain
  // app background (the in-app splash follows) instead of a status message.
  const blankStart = <View style={{ flex: 1, backgroundColor: palette.bg }} />;

  if (!fontsLoaded && !fontGraceReached) {
    return blankStart;
  }

  if (configurationError) {
    return centeredMessage(
      "Hungry is temporarily unavailable",
      `${configurationError} Install the latest build or contact Hungry support.`,
    );
  }

  if (minimumVersion && isOlderAppVersion(Constants.expoConfig?.version ?? "", minimumVersion)) {
    return centeredMessage(
      "Update Hungry",
      "Install the latest version from your device’s app store to continue.",
    );
  }

  if (!isBootstrapReady || !isAuthReady || !initialLinkChecked) {
    return blankStart;
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <BottomSheetModalProvider>
        <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
        {showRootNavigator ? <RootNavigator theme={theme} /> : <PreAuthNavigator theme={theme} />}
        <SignInPromptSheet />
        <SafetyActionsSheet />
        <AnalyticsConsentPrompt />
        <AiSearchConsentPrompt />
        <ChoiceSheetHost />
      </BottomSheetModalProvider>
    </View>
  );
}
