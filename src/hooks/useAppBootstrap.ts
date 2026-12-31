import NetInfo from "@react-native-community/netinfo";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { navigationRef } from "@/app/navigation/RootNavigator";
import { AppState } from "react-native";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { getAuthUserProvider, isNewAccount } from "@/features/auth/firstSignIn";
import { warmHomeFeed } from "@/features/discover/warmHomeFeed";
import { warmReviewFeed } from "@/features/review/warmReviewFeed";
import { hydrateShareAttribution } from "@/features/share/shareAttribution";
import { setAnalyticsSink, trackAnalyticsEvent } from "@/lib/analytics";
import { applySignedInProfile } from "@/features/auth/applySignedInProfile";
import { isNetworkOffline } from "@/lib/network/connectivity";
import {
  getConfiguredDataSource,
  getSupabaseClient,
  setConfiguredDataSource,
} from "@/lib/services/supabase/client";
import {
  getHungryService,
  setMockServiceProvider,
  setSupabaseServiceProvider,
} from "@/lib/services/serviceProvider";
import { applyAnalyticsPreference, shouldEnablePostHogSink } from "@/lib/analytics/preference";
import { useConsentStore } from "@/store/useConsentStore";
import { useLifecycleStore } from "@/store/useLifecycleStore";
import { useLocationStore } from "@/store/useLocationStore";
import { isMerchantModeActive, useMerchantStore } from "@/store/useMerchantStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { reportError } from "@/lib/monitoring/reportError";

function getProfileStoreState() {
  const { useProfileStore } =
    require("@/store/useProfileStore") as typeof import("@/store/useProfileStore");
  return useProfileStore.getState();
}

function syncProfile(isAuthenticated: boolean, userId?: string | null) {
  getProfileStoreState().syncProfile(isAuthenticated, userId);
}

// A remembered Merchant mode holds the splash until the account check settles; past this, use
// the cached account so a slow network does not keep the app on the splash.
const MERCHANT_LAUNCH_CHECK_TIMEOUT_MS = 5000;

function runAfterMerchantStoreHydration(callback: () => void): () => void {
  if (useMerchantStore.persist.hasHydrated()) {
    callback();
    return () => undefined;
  }
  return useMerchantStore.persist.onFinishHydration(() => callback());
}

// Loads the signed-in user's merchant account with the session (not only when Profile mounts).
// Resolves whether the user still has one; on failure or timeout, falls back to the cached account.
async function syncMerchantAccountForSession(isCurrent: () => boolean): Promise<boolean> {
  const cachedAccount = useMerchantStore.getState().account;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const account = await Promise.race([
      getHungryService().merchant.getMerchantAccount(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Merchant account check timed out")),
          MERCHANT_LAUNCH_CHECK_TIMEOUT_MS,
        );
      }),
    ]);
    if (isCurrent()) useMerchantStore.getState().setAccount(account);
    return account !== null;
  } catch {
    return cachedAccount !== null;
  } finally {
    clearTimeout(timeout);
  }
}

type BrowserIdleHandle = number;
type ApplyAuthStateFromSession = ReturnType<
  typeof useSessionStore.getState
>["applyAuthStateFromSession"];

function isUuidLikeAuthUserId(value?: string | null): value is string {
  return Boolean(
    value?.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
  );
}

function runAfterIdle(callback: () => void) {
  const requestIdle = globalThis.requestIdleCallback ?? null;
  if (typeof requestIdle === "function") {
    const handle = requestIdle(callback) as BrowserIdleHandle;
    const cancel = globalThis.cancelIdleCallback;
    return () => {
      if (typeof cancel === "function") cancel(handle);
    };
  }

  const timeout = setTimeout(callback, 0);
  return () => clearTimeout(timeout);
}

function shouldWarmLegacyRepositoryCache() {
  return process.env.EXPO_PUBLIC_HUNGRY_LEGACY_CACHE_WARMUP === "1";
}

// supabase-js reports a refresh that failed for network reasons as
// AuthRetryableFetchError (status 0). Only then is "no session" not final.
function isRetryableAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, status } = error as { name?: unknown; status?: unknown };
  return name === "AuthRetryableFetchError" || status === 0;
}

// getSession() may try a token refresh, and offline that can hang long after Splash should
// have moved on. After this long the restored state is kept as if the refresh had failed
// for network reasons, and the auth listener corrects it when the answer arrives.
const AUTH_RESTORE_TIMEOUT_MS = 5000;

function getSessionWithTimeout(client: NonNullable<ReturnType<typeof getSupabaseClient>>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<{
    data: { session: null };
    error: { name: string; status: number };
  }>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          data: { session: null },
          error: { name: "AuthRetryableFetchError", status: 0 },
        }),
      AUTH_RESTORE_TIMEOUT_MS,
    );
  });
  return Promise.race([client.auth.getSession(), timeout]).finally(() => clearTimeout(timer));
}

function preserveRestoredAuthState(applyAuthStateFromSession: ApplyAuthStateFromSession): boolean {
  const restoredSession = useSessionStore.getState();
  const userId = restoredSession.authenticatedUserId;
  const isValidUuid = isUuidLikeAuthUserId(userId);

  if (restoredSession.isAuthenticated && restoredSession.authenticatedUserId && isValidUuid) {
    applyAuthStateFromSession({
      isAuthenticated: true,
      userId: restoredSession.authenticatedUserId,
    });
    return true;
  }

  return false;
}

export function useAppBootstrap() {
  const hasHydrated = useSessionStore((state) => state.hasHydrated);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const authenticatedUserId = useSessionStore((state) => state.authenticatedUserId);
  const authDataSource = useSessionStore((state) => state.authDataSource);
  const isAuthReady = useSessionStore((state) => state.isAuthReady);
  const applyAuthStateFromSession = useSessionStore((state) => state.applyAuthStateFromSession);
  const markAuthReady = useSessionStore((state) => state.markAuthReady);
  const setOffline = useUIStore((state) => state.setOffline);
  const isDeveloperMode = useMerchantStore((state) => state.developerMerchantMode);
  const isMerchantMode = useMerchantStore(isMerchantModeActive);
  const isUserMode = !isDeveloperMode && !isMerchantMode;
  const previousAuth = useRef<boolean | undefined>(undefined);
  const [isDataSourceReady, setIsDataSourceReady] = useState(false);
  const hasTrackedLaunch = useRef(false);
  const hasConfiguredAnalyticsSink = useRef(false);
  const merchantAccountSyncedFor = useRef<string | null>(null);

  useEffect(() => {
    if (hasConfiguredAnalyticsSink.current) return;
    hasConfiguredAnalyticsSink.current = true;

    let cancelIdle: (() => void) | undefined;
    const configure = () => {
      if (
        !(useUIStore.persist?.hasHydrated?.() ?? true) ||
        !(useConsentStore.persist?.hasHydrated?.() ?? true)
      ) {
        return;
      }
      const enabled =
        useConsentStore.getState().analyticsAsked && useUIStore.getState().analyticsEnabled;
      applyAnalyticsPreference(enabled);
      if (!enabled) return;
      cancelIdle = runAfterIdle(() => {
        if (!shouldEnablePostHogSink()) return;
        const { posthogSink } =
          require("@/lib/analytics/posthogSink") as typeof import("@/lib/analytics/posthogSink");
        setAnalyticsSink(posthogSink, { replayBufferedEvents: true });
      });
    };

    configure();
    const stopUI = useUIStore.persist?.onFinishHydration?.(configure);
    const stopConsent = useConsentStore.persist?.onFinishHydration?.(configure);
    return () => {
      stopUI?.();
      stopConsent?.();
      cancelIdle?.();
    };
  }, []);

  useEffect(() => {
    void hydrateShareAttribution();
  }, []);

  useEffect(() => {
    // Update Home to the diner's current GPS location on every cold launch and when returning
    // from the background. Never prompts for OS permission and never starts a live watch.
    const isHomeRouteActive = () => {
      if (!navigationRef.isReady()) return true;
      const route = navigationRef.getCurrentRoute();
      if (!route) return true;
      return route.name === "Home" || route.name === "Discover";
    };

    const refreshCurrentLocationOnLaunch = () => {
      void (async () => {
        if (!isHomeRouteActive()) return;
        const startedAt = Date.now();
        await useLocationStore.getState().syncLocationPermission({ clearManualOnGrant: true });
        const state = useLocationStore.getState();
        if (state.permission !== "granted") return;
        if (state.manualCoordinate || state.manualLocation || state.manualPlaceName) {
          await state.clearManualLocation();
        } else if ((state.lastLocationFixAt ?? 0) < startedAt) {
          await state.refreshLocation({ force: true });
        }
      })();
    };

    const stopHydration = useLocationStore.persist.hasHydrated()
      ? (refreshCurrentLocationOnLaunch(), undefined)
      : useLocationStore.persist.onFinishHydration(refreshCurrentLocationOnLaunch);

    let previousAppState = AppState.currentState;
    let backgroundedAt = 0;
    const appStateSubscription =
      typeof AppState?.addEventListener === "function"
        ? AppState.addEventListener("change", (nextAppState) => {
            if (nextAppState === "background" || nextAppState === "inactive") {
              if (!backgroundedAt) backgroundedAt = Date.now();
            }
            const resumedToActive =
              (previousAppState === "background" || previousAppState === "inactive") &&
              nextAppState === "active";
            const awayLongEnough =
              previousAppState === "background" ||
              (backgroundedAt > 0 && Date.now() - backgroundedAt >= 3_000);
            previousAppState = nextAppState;
            if (nextAppState === "active") backgroundedAt = 0;
            if (
              !resumedToActive ||
              !awayLongEnough ||
              !useLocationStore.persist.hasHydrated() ||
              !isHomeRouteActive()
            ) {
              return;
            }
            void (async () => {
              await useLocationStore
                .getState()
                .syncLocationPermission({ clearManualOnGrant: true });
              const state = useLocationStore.getState();
              if (state.permission !== "granted") return;
              if (state.manualCoordinate || state.manualLocation || state.manualPlaceName) {
                await state.clearManualLocation();
              } else {
                await state.refreshLocation({ force: true });
              }
            })();
          })
        : undefined;

    return () => {
      stopHydration?.();
      appStateSubscription?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (hasTrackedLaunch.current) {
      return;
    }
    hasTrackedLaunch.current = true;

    const cancelTask = runAfterIdle(() => {
      trackAnalyticsEvent("app_launched", {
        is_authenticated: isAuthenticated,
      });
    });

    return cancelTask;
  }, [isAuthenticated]);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      // Offline is non-blocking (the offline page covers Home); the
      // current screen stays put, and authenticated catalog reads keep their
      // classified read-only Excel fallback. `null` reachability is not offline.
      setOffline(isNetworkOffline(state));
    });

    return unsubscribe;
  }, [setOffline]);

  useLayoutEffect(() => {
    if (!isUserMode) {
      setIsDataSourceReady(false);
      const restoredMockSession =
        isAuthenticated &&
        authenticatedUserId &&
        (authDataSource === "mock" ||
          (authDataSource !== "supabase" && !isUuidLikeAuthUserId(authenticatedUserId)));

      if (restoredMockSession) setMockServiceProvider();
      setIsDataSourceReady(true);
      return;
    }

    const configuredDataSource = getConfiguredDataSource();
    setIsDataSourceReady(false);

    if (configuredDataSource === "mock") {
      setMockServiceProvider();
      syncProfile(isAuthenticated, authenticatedUserId);
      setIsDataSourceReady(true);
      return;
    }

    // Released user mode is always Supabase-authenticated. Excel is exposed
    // only inside the authenticated read wrapper, never as the app provider.
    const hasValidSupabaseAuth =
      isAuthenticated && authDataSource === "supabase" && isUuidLikeAuthUserId(authenticatedUserId);
    setConfiguredDataSource("supabase");
    setSupabaseServiceProvider();
    if (isAuthenticated && !hasValidSupabaseAuth) {
      applyAuthStateFromSession({ isAuthenticated: false, userId: null });
    }

    syncProfile(hasValidSupabaseAuth, authenticatedUserId);
    setIsDataSourceReady(true);

    if (shouldWarmLegacyRepositoryCache()) {
      const cancelWarmup = runAfterIdle(() => {
        const { refreshSupabaseRepositoryCache } =
          require("@/lib/services/supabase/supabaseRepository") as typeof import("@/lib/services/supabase/supabaseRepository");
        void refreshSupabaseRepositoryCache().catch(() => undefined);
      });
      return cancelWarmup;
    }
  }, [authDataSource, applyAuthStateFromSession, authenticatedUserId, isAuthenticated, isUserMode]);

  useEffect(() => {
    if (!hasHydrated) return;

    if (getConfiguredDataSource() !== "supabase") {
      markAuthReady();
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      applyAuthStateFromSession({ isAuthenticated: false, userId: null });
      return;
    }

    let active = true;

    // A sign-out the app was closed during is finished before any stored session
    // is restored, so the user is not signed straight back in.
    void useSessionStore
      .getState()
      .finishPendingSignOut()
      .then(() => getSessionWithTimeout(client))
      .then(({ data, error }) => {
        if (!active) return;
        if (useSessionStore.getState().signOutPending) {
          // The stored session could not be cleared; stay signed out in the app.
          applyAuthStateFromSession({ isAuthenticated: false, userId: null });
          return;
        }
        const user = data.session?.user;
        if (!user) {
          // No session is final (expired or revoked) unless the refresh only
          // failed for network reasons; otherwise a stale local session would
          // look signed in while every write fails.
          if (isRetryableAuthError(error) && preserveRestoredAuthState(applyAuthStateFromSession)) {
            return;
          }
          applyAuthStateFromSession({ isAuthenticated: false, userId: null });
          return;
        }

        // This user id came from the SecureStore-backed Supabase session, not
        // from persisted app metadata. It is therefore valid for offline catalog
        // continuity while the access token remains restored locally.
        applyAuthStateFromSession({
          isAuthenticated: true,
          userId: user.id,
          email: user.email,
        });
        void warmHomeFeed();
        const cancelProfileHydration = runAfterIdle(() => {
          void getHungryService()
            .profile.getProfile()
            .then(async (profile) => {
              if (!active) return;
              // Retry a durable provisional onboarding migration after a cold
              // restore before accepting a potentially older profile read.
              await applySignedInProfile(profile);
            })
            .catch((error: unknown) =>
              reportError(error, { screen: "app_bootstrap", action: "hydrate_profile" }),
            );
        });
        if (!active) cancelProfileHydration();
      })
      .catch(() => {
        if (!active) return;
        // Network/storage failures during bootstrap should not force a logout
        // when a prior local session was already restored. The next successful
        // auth event will reconcile Supabase state; explicit sign-out still
        // clears both Supabase tokens and the local session store.
        if (preserveRestoredAuthState(applyAuthStateFromSession)) {
          return;
        }

        applyAuthStateFromSession({
          isAuthenticated: false,
          userId: null,
        });
      });

    const { data: subscription } = client.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      // The session being signed out may still refresh; only a new sign-in counts.
      if (user && event !== "SIGNED_IN" && useSessionStore.getState().signOutPending) {
        return;
      }
      if (!user) {
        // getSession() above settles the startup session; any later null
        // session means signed out.
        if (event === "INITIAL_SESSION") {
          return;
        }
        // A sign-out the user did not start (the refresh token was revoked or expired)
        // leaves the session store signed in; say so instead of quietly making a guest.
        applyAuthStateFromSession({
          isAuthenticated: false,
          userId: null,
          sessionExpired: event === "SIGNED_OUT",
        });
        return;
      }

      // A new account is one that has not finished onboarding (a fact stored on the account,
      // not a clock window). A code reset also signs in, but only an existing account resets.
      const isNewUser =
        event === "SIGNED_IN" &&
        !useSessionStore.getState().passwordRecoveryInProgress &&
        isNewAccount(user);
      // Whether onboarding runs is decided here from the account, not by the
      // screen that started the sign-in: an existing account that signs in
      // skips first-run onboarding, a brand-new one goes through it. Only a
      // fresh sign-in counts, not a SIGNED_IN replayed for a restored session.
      // A reset link raises PASSWORD_RECOVERY instead of SIGNED_IN: the same existing
      // account, so it must not be sent through onboarding afterwards.
      const isFreshSignIn =
        (event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") &&
        !useSessionStore.getState().isAuthenticated;
      applyAuthStateFromSession({
        isAuthenticated: true,
        userId: user.id,
        email: user.email,
        authProvider: getAuthUserProvider(user),
        isNewUser,
        completedOnboarding: isFreshSignIn && !isNewUser ? true : undefined,
      });
      // Interactive sign-in applies its session profile. Cold-session restoration
      // above performs one idle profile hydration without racing that merge.
      if (event === "TOKEN_REFRESHED") {
        // The authenticated state already carries the refreshed local session.
      }
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [applyAuthStateFromSession, hasHydrated, markAuthReady]);

  // Settle a remembered Merchant mode once auth is known: restore it only for a signed-in user who
  // still has a merchant account; otherwise clear it so the app opens in customer mode.
  useEffect(() => {
    if (!isAuthReady || !isDataSourceReady) {
      return;
    }

    let active = true;
    const cancelHydrationWait = runAfterMerchantStoreHydration(() => {
      if (!active) return;
      const merchantStore = useMerchantStore.getState();
      if (!isAuthenticated || !FEATURE_FLAGS.merchantCentreEnabled) {
        merchantAccountSyncedFor.current = null;
        merchantStore.resolveMerchantModeRestore(false);
        return;
      }

      const userKey = authenticatedUserId ?? "signed-in";
      if (merchantAccountSyncedFor.current === userKey) {
        merchantStore.resolveMerchantModeRestore(merchantStore.account !== null);
        return;
      }

      void syncMerchantAccountForSession(() => active).then((hasMerchantAccount) => {
        if (!active) return;
        merchantAccountSyncedFor.current = userKey;
        useMerchantStore.getState().resolveMerchantModeRestore(hasMerchantAccount);
      });
    });

    return () => {
      active = false;
      cancelHydrationWait();
    };
  }, [authenticatedUserId, isAuthReady, isAuthenticated, isDataSourceReady]);

  // Record today's visit for the lifecycle state (the server keeps one row per Singapore day).
  useEffect(() => {
    if (!isAuthReady || !isDataSourceReady || !isAuthenticated) {
      return;
    }

    void useLifecycleStore.getState().recordAppOpen();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void useLifecycleStore.getState().recordAppOpen();
    });
    return () => {
      subscription.remove();
      // A different (or no) user next: their state is recorded afresh.
      useLifecycleStore.getState().reset();
    };
  }, [authenticatedUserId, isAuthReady, isAuthenticated, isDataSourceReady]);

  useEffect(() => {
    const profileNeedsRepair =
      isUserMode &&
      getProfileStoreState().profile &&
      !isUuidLikeAuthUserId(getProfileStoreState().profile.id) &&
      getProfileStoreState().profile.id !== "guest-user";

    // Keep persisted profile customisations on cold start. Only resync the base
    // profile when auth state actually changes or an old fixture id is present.
    if (previousAuth.current === undefined) {
      if (profileNeedsRepair) {
        syncProfile(
          isAuthenticated && isUuidLikeAuthUserId(authenticatedUserId),
          authenticatedUserId,
        );
      }
      previousAuth.current = isAuthenticated;
      return;
    }

    if (!profileNeedsRepair && previousAuth.current === isAuthenticated) return;

    syncProfile(isAuthenticated, authenticatedUserId);
    previousAuth.current = isAuthenticated;
  }, [authenticatedUserId, isAuthenticated, isUserMode]);

  return isDataSourceReady;
}
