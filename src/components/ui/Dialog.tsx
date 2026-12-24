import React, { useEffect } from "react";
import { AccessibilityInfo, View, StyleSheet, Modal, Pressable } from "react-native";
import Animated, { FadeIn, ZoomIn } from "react-native-reanimated";
import { AppText } from "./AppText";
import { Button } from "./Button";
import { warnHaptic } from "@/lib/haptics";
import { EASE_OUT } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

interface DialogButton {
  text: string;
  onPress?: () => void;
  style?: "default" | "cancel" | "destructive";
}

interface DialogProps {
  visible: boolean;
  title: string;
  message?: string;
  buttons: DialogButton[];
  onClose: () => void;
}

/**
 * Accessibility contract:
 * - Dialog open state is announced with the title.
 * - The backdrop is an explicit labelled dismiss target.
 * - Nested action buttons remain reachable; do not group the dialog container as one element.
 */
export function Dialog({ visible, title, message, buttons, onClose }: DialogProps) {
  const { componentCornerCurve, componentRadii, palette, reducedMotion, spacing, shadows } =
    useHungryTheme();

  const hasDestructiveButton = buttons.some((button) => button.style === "destructive");
  useEffect(() => {
    if (visible) {
      AccessibilityInfo.announceForAccessibility(title);
      // A dialog that asks before something is deleted gets one warning tap as it opens.
      if (hasDestructiveButton) warnHaptic();
    }
  }, [hasDestructiveButton, title, visible]);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      transparent
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <View
        style={[
          styles.overlay,
          {
            backgroundColor: palette.overlay,
            padding: spacing[6],
          },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close dialog"
          accessibilityHint="Dismisses the dialog"
        />
        <Animated.View
          entering={
            reducedMotion
              ? FadeIn.duration(150)
              : ZoomIn.duration(180)
                  .withInitialValues({ transform: [{ scale: 0.95 }] })
                  .easing(EASE_OUT)
          }
          accessibilityViewIsModal
          style={[
            styles.container,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderWidth: 1,
              borderRadius: componentRadii.card,
              borderCurve: componentCornerCurve.borderCurve,
              padding: spacing[6],
              ...shadows.floating,
            },
          ]}
        >
          <AppText accessibilityRole="header" variant="h3" style={{ marginBottom: spacing[2] }}>
            {title}
          </AppText>
          {message ? (
            <AppText variant="bodySmall" tone="secondary" style={{ marginBottom: spacing[6] }}>
              {message}
            </AppText>
          ) : null}

          <View style={{ gap: spacing[3] }}>
            {buttons.map((btn, index) => (
              <Button
                key={index}
                label={btn.text}
                variant={
                  // Destructive uses the AA-checked destructive fill + light label
                  // (was primary + red override: dark text on red, ~3.3:1).
                  btn.style === "destructive"
                    ? "destructive"
                    : btn.style === "cancel"
                      ? "ghost"
                      : "secondary"
                }
                onPress={() => {
                  btn.onPress?.();
                  onClose();
                }}
                fullWidth
              />
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
  },
  container: {
    width: "100%",
    maxWidth: 400,
    alignSelf: "center",
  },
});
