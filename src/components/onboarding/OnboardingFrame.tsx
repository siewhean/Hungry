import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChevronLeft } from "@/components/ui/appSymbolIcons";

import { FlowProgressBar } from "@/components/onboarding/FlowProgressBar";
import { AppSymbol, AppText } from "@/components/ui";
import type { OnboardingFlowScreen } from "@/features/onboarding/onboardingFlow";
import { tapHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

type Props = {
  screen: OnboardingFlowScreen;
  onBack: () => void;
  children: ReactNode;
  /** Buttons and links at the bottom: Continue first, then any Skip links. */
  footer?: ReactNode;
  /** false: the children lay out themselves (a screen that must not scroll). */
  scroll?: boolean;
  /** Dark stage (used by the full-screen swipe deck). */
  variant?: "light" | "dark";
  /** Optional centered title shown in place of the progress bar (dark swipe header). */
  headerTitle?: string;
  /** Optional right accessory aligned in the top bar (e.g. "1 of 5"). */
  headerRight?: ReactNode;
  /** Accessibility label for the back button (defaults to "Back"). */
  backLabel?: string;
  /** Custom progress indicator slot (defaults to FlowProgressBar). */
  progressSlot?: ReactNode;
};

/** Minimal back chevron + unified progress bar on top, content in the middle, pill buttons below. */
export function OnboardingFrame({
  screen,
  onBack,
  children,
  footer,
  scroll = true,
  variant = "light",
  headerTitle,
  headerRight,
  backLabel = "Back",
  progressSlot,
}: Props) {
  const { palette, spacing } = useHungryTheme();
  const compact = useWindowDimensions().width < 360;
  const horizontalPadding = compact ? spacing[4] : spacing[5];
  const headerMinHeight = compact ? spacing[12] : spacing[16];
  const isDarkStage = variant === "dark";
  const backgroundColor = isDarkStage ? palette.navy : palette.bg;
  const iconColor = isDarkStage ? palette.white : palette.text;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor }} edges={["top", "left", "right", "bottom"]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[3],
            minHeight: headerMinHeight,
            paddingHorizontal: horizontalPadding,
            paddingVertical: compact ? spacing[1] : spacing[2],
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            hitSlop={8}
            onPress={() => {
              tapHaptic();
              onBack();
            }}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              marginLeft: -spacing[2],
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <AppSymbol name="chevron.left" fallback={ChevronLeft} size={24} color={iconColor} />
          </Pressable>
          <View style={{ flex: 1 }}>
            {headerTitle ? (
              <AppText
                variant="bodyBold"
                style={{
                  color: isDarkStage ? palette.white : palette.text,
                  textAlign: "center",
                }}
              >
                {headerTitle}
              </AppText>
            ) : (
              (progressSlot ?? <FlowProgressBar screen={screen} variant={variant} />)
            )}
          </View>
          {headerRight ? (
            <View style={{ minWidth: 44, alignItems: "flex-end" }}>{headerRight}</View>
          ) : headerTitle ? (
            <View style={{ width: 44 }} />
          ) : null}
        </View>

        {scroll ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              gap: spacing[4],
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing[1],
              paddingBottom: spacing[6],
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {children}
          </ScrollView>
        ) : (
          <View
            style={{
              flex: 1,
              gap: spacing[3],
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing[1],
            }}
          >
            {children}
          </View>
        )}

        {footer ? (
          <View
            style={{
              gap: spacing[2] + spacing[0.5],
              paddingBottom: spacing[5],
              paddingHorizontal: horizontalPadding,
              paddingTop: spacing[3],
            }}
          >
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
