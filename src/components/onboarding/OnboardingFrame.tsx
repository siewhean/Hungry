import type { ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { FlowProgressBar } from "@/components/onboarding/FlowProgressBar";
import { CircularGlassButton } from "@/components/ui/CircularGlassButton";
import type { OnboardingFlowScreen } from "@/features/onboarding/onboardingFlow";
import { useHungryTheme } from "@/theme";

type Props = {
  screen: OnboardingFlowScreen;
  onBack: () => void;
  children: ReactNode;
  /** Buttons and links at the bottom: Continue first, then any Skip links. */
  footer?: ReactNode;
  /** false: the children lay out themselves (a screen that must not scroll). */
  scroll?: boolean;
};

/** Circular glass back pill + unified progress bar on top, content in the middle, buttons below. */
export function OnboardingFrame({ screen, onBack, children, footer, scroll = true }: Props) {
  const { palette, spacing } = useHungryTheme();
  const compact = useWindowDimensions().width < 360;
  const horizontalPadding = compact ? spacing[2] : spacing[3];
  const headerMinHeight = compact ? spacing[12] + spacing[1] : spacing[16];
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: palette.bg }}
      edges={["top", "left", "right", "bottom"]}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: spacing[2],
            minHeight: headerMinHeight,
            paddingHorizontal: horizontalPadding,
            paddingVertical: compact ? spacing[1] : spacing[3],
          }}
        >
          <CircularGlassButton
            icon="back"
            onPress={onBack}
            accessibilityLabel="Back"
            iconSize={20}
          />
          <View style={{ flex: 1 }}>
            <FlowProgressBar screen={screen} />
          </View>
        </View>

        {scroll ? (
          <ScrollView
            contentContainerStyle={{
              gap: spacing[3],
              paddingHorizontal: horizontalPadding,
              paddingBottom: spacing[8],
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {children}
          </ScrollView>
        ) : (
          <View style={{ flex: 1, gap: spacing[3], paddingHorizontal: horizontalPadding }}>
            {children}
          </View>
        )}

        {footer ? (
          <View
            style={{
              gap: spacing[2] + spacing[0.5],
              paddingBottom: spacing[6] + spacing[1],
              paddingHorizontal: spacing[6],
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
