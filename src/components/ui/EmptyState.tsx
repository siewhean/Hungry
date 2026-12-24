import { isValidElement, type ReactNode } from "react";
import { Alert, Share, View } from "react-native";
import * as Clipboard from "expo-clipboard";

import { useHungryTheme } from "@/theme";
import { AppSymbol, type AppSymbolName } from "./AppSymbol";
import { AppText } from "./AppText";
import { Button } from "./Button";

// Raw error text and the "Send error" share action are debugging aids for internal
// builds. Production users only see the friendly title/body.
const showDebugErrorDetails =
  (typeof __DEV__ !== "undefined" && __DEV__) ||
  (process.env.EXPO_PUBLIC_APP_ENV !== undefined &&
    process.env.EXPO_PUBLIC_APP_ENV !== "production");

/** Why the page has nothing to show; picks the symbol when a page passes no icon of its own. */
export type EmptyStateKind = "error" | "offline" | "search";

const KIND_SYMBOLS: Record<EmptyStateKind, AppSymbolName> = {
  error: "retry",
  offline: "offline",
  search: "searchEmpty",
};

interface EmptyStateProps {
  title: string;
  /** Optional: a title and its buttons often say it all. */
  body?: string;
  /** A symbol sits in a soft circle; an illustration is drawn as it is. */
  icon?: ReactNode;
  kind?: EmptyStateKind;
  ctaLabel?: string;
  onPress?: () => void;
  errorMessage?: string;
  sendErrorLabel?: string;
  sendErrorContext?: string;
  onSendError?: () => void;
}

export function EmptyState({
  title,
  body,
  icon,
  kind,
  ctaLabel,
  onPress,
  errorMessage,
  sendErrorLabel,
  sendErrorContext,
  onSendError,
}: EmptyStateProps) {
  const { palette, radii, spacing } = useHungryTheme();
  const symbol =
    icon ??
    (kind ? (
      <AppSymbol
        name={KIND_SYMBOLS[kind]}
        size={32}
        weight="regular"
        color={palette.textSecondary}
      />
    ) : null);
  const isSymbol = isValidElement(symbol) && symbol.type === AppSymbol;
  const reportContext = sendErrorContext ?? "Hungry screen";
  const resolvedOnSendError = !showDebugErrorDetails
    ? undefined
    : onSendError
      ? onSendError
      : errorMessage
        ? async () => {
            const payload = `${reportContext}\n${title}\n${errorMessage}`;
            try {
              await Clipboard.setStringAsync(payload);
            } catch {}
            try {
              await Share.share({ message: payload, title: "Hungry App Error Report" });
            } catch {
              Alert.alert(
                "Error report",
                "Unable to open sharing options. Error text copied to clipboard.",
              );
            }
          }
        : undefined;

  return (
    <View
      style={{
        alignItems: "center",
        gap: spacing[2],
        padding: spacing[4],
      }}
    >
      {symbol ? (
        <View
          style={[
            { alignItems: "center", justifyContent: "center" },
            isSymbol && {
              backgroundColor: palette.bgSoft,
              borderRadius: radii.pill,
              height: 72,
              marginBottom: spacing[1],
              width: 72,
            },
          ]}
        >
          {symbol}
        </View>
      ) : null}
      <AppText variant="h3" accessibilityRole="header" style={{ textAlign: "center" }}>
        {title}
      </AppText>
      {body ? (
        <AppText tone="secondary" style={{ textAlign: "center" }}>
          {body}
        </AppText>
      ) : null}
      {showDebugErrorDetails && errorMessage ? (
        <AppText tone="muted" variant="bodySmall" style={{ textAlign: "center" }}>
          {errorMessage}
        </AppText>
      ) : null}
      {ctaLabel ? (
        <Button
          label={ctaLabel}
          onPress={onPress}
          fullWidth={false}
          style={{ marginTop: spacing[2], minWidth: 200 }}
        />
      ) : null}
      {resolvedOnSendError ? (
        <Button
          label={sendErrorLabel ?? "Send error"}
          variant="secondary"
          onPress={resolvedOnSendError}
        />
      ) : null}
    </View>
  );
}
