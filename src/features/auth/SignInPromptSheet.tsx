import { useEffect, useRef } from "react";
import { View } from "react-native";
import type { BottomSheetModal } from "@gorhom/bottom-sheet";

import { navigationRef } from "@/app/navigation/RootNavigator";
import { AppText, BottomSheet, Button } from "@/components/ui";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { useProfileStore } from "@/store/useProfileStore";
import { reportError } from "@/lib/monitoring/reportError";
import { isGuestIntentReturn, runGuestIntent } from "./guestIntent";
import { clearPendingDishSave } from "./pendingDishSave";

/**
 * One app-wide sheet for guest gates ("Sign in to save Chicken Rice"). "Create account"
 * and "Sign in" open the shared sign-up and Login screens (a new user is not made to hunt
 * for the small link on "Welcome back"); after sign-in the pending action runs once.
 * "Not now" (or swiping the sheet away) drops the action and the return route.
 */
export function SignInPromptSheet() {
  const { spacing } = useHungryTheme();
  const sheetRef = useRef<BottomSheetModal>(null);
  const goingToSignIn = useRef(false);
  const prompt = useUIStore((state) => state.signInPrompt);
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const onboarded = useSessionStore((state) => state.hasCompletedOnboarding);
  const activeProfileId = useProfileStore((state) => state.profile.id);
  useEffect(() => {
    if (!isAuthenticated || !onboarded) return;
    const resume = () => {
      const session = useSessionStore.getState();
      const intent = session.pendingGuestIntent;
      const userId = session.authenticatedUserId;
      if (!intent || !userId || userId !== activeProfileId) return;
      if (intent.expiresAt <= Date.now()) {
        useSessionStore.setState({ pendingGuestIntent: undefined });
        return;
      }
      if (!navigationRef.isReady() || !isGuestIntentReturn(intent, navigationRef.getCurrentRoute()))
        return;
      useSessionStore.setState({ pendingGuestIntent: undefined });
      const failed = () =>
        useUIStore.getState().showToast({
          message: "Couldn't finish that action. Try again on this page.",
          tone: "warning",
        });
      void runGuestIntent(intent, userId)
        .then((done) => {
          if (!done && useSessionStore.getState().authenticatedUserId === userId) failed();
        })
        .catch((error: unknown) => {
          reportError(error, { area: "resume_guest_intent" });
          if (useSessionStore.getState().authenticatedUserId === userId) failed();
        });
    };
    const unsubscribe = navigationRef.addListener("state", resume);
    resume();
    return unsubscribe;
  }, [isAuthenticated, onboarded, activeProfileId]);

  useEffect(() => {
    if (prompt) {
      goingToSignIn.current = false;
      sheetRef.current?.present();
    } else {
      sheetRef.current?.dismiss();
    }
  }, [prompt]);

  // RootNavigator returns to the gated screen on sign-in; finish the action after that.
  useEffect(() => {
    if (!isAuthenticated) return;
    const action = useUIStore.getState().takePendingAuthAction();
    if (!action) return;
    const timer = setTimeout(action, 0);
    return () => clearTimeout(timer);
  }, [isAuthenticated]);

  const handleDismiss = () => {
    const ui = useUIStore.getState();
    if (!goingToSignIn.current) {
      ui.takePendingAuthAction();
      clearPendingDishSave();
      useSessionStore.setState({ returnRoute: undefined, pendingGuestIntent: undefined });
    }
    ui.closeSignInPrompt();
  };

  const openAuth = (screen: "Login" | "SignUp") => {
    goingToSignIn.current = true;
    const title = prompt?.title;
    useUIStore.getState().closeSignInPrompt();
    if (!navigationRef.isReady()) return;
    // Both pages say why the user is there ("Sign in to save Chicken Rice").
    if (screen === "Login") {
      navigationRef.navigate("AuthStack", { screen: "Login", params: { title } });
    } else {
      navigationRef.navigate("AuthStack", { screen: "SignUp", params: { reason: title } });
    }
  };

  return (
    <BottomSheet
      ref={sheetRef}
      snapPoints={["44%"]}
      accessibilityLabel="Sign in to continue"
      onDismiss={handleDismiss}
    >
      <View style={{ gap: spacing[3] }}>
        <AppText variant="h3" accessibilityRole="header">
          {prompt?.title ?? "Sign in to continue"}
        </AppText>
        <AppText tone="secondary">
          We&apos;ll finish this for you as soon as you&apos;re signed in.
        </AppText>
        <Button label="Create account" onPress={() => openAuth("SignUp")} />
        <Button label="Sign in" variant="secondary" onPress={() => openAuth("Login")} />
        <Button label="Not now" variant="ghost" onPress={() => sheetRef.current?.dismiss()} />
      </View>
    </BottomSheet>
  );
}
