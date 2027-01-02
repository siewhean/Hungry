import { Pressable } from "react-native";

import { AppText } from "@/components/ui";
import { AUTH_COPY } from "./authCopy";

/**
 * The way out of "Incorrect email or password." An account opened with an emailed code never had
 * a password, so this says how to get one. It reads the same for every address, so it never tells
 * whether an account exists.
 */
export function WrongPasswordHelp({ onSetPassword }: { onSetPassword: () => void }) {
  return (
    <>
      <AppText variant="bodySmall">{AUTH_COPY.login.noPasswordHint}</AppText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={AUTH_COPY.login.setPasswordAction}
        accessibilityHint="Opens password reset with your email filled in"
        onPress={onSetPassword}
        style={{ justifyContent: "center", minHeight: 44 }}
      >
        <AppText variant="bodyBold" tone="accent">
          {AUTH_COPY.login.setPasswordAction}
        </AppText>
      </Pressable>
    </>
  );
}
