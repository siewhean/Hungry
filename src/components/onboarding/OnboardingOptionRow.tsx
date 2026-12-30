import { useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { Check } from "@/components/ui/appSymbolIcons";

import { AppSymbol, AppText, PressableScale, type AppSymbolName } from "@/components/ui";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { selectHaptic } from "@/lib/haptics";
import { SPRING_FLICK, SPRING_SNAPPY } from "@/lib/motion/presets";
import { useHungryTheme } from "@/theme";

type Props = {
  label: string;
  description?: string;
  leadingIcon?: AppSymbolName;
  selected: boolean;
  onPress: () => void;
  role?: "radio" | "checkbox" | "button";
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
};

/**
 * Full-width selectable option row: soft surface at rest, inverting to crisp dark fill with
 * a spring-animated checkmark and icon pop when selected.
 */
export function OnboardingOptionRow({
  label,
  description,
  leadingIcon,
  selected,
  onPress,
  role = "radio",
  accessibilityLabel,
  accessibilityHint,
  testID,
}: Props) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const selectedBg = colorScheme === "dark" ? palette.orange : palette.navy;
  const selectedFg = palette.white;

  const checkScale = useSharedValue(selected ? 1 : 0.4);
  const checkOpacity = useSharedValue(selected ? 1 : 0);
  const iconScale = useSharedValue(1);

  useEffect(() => {
    const targetScale = selected ? 1 : 0.4;
    const targetOpacity = selected ? 1 : 0;
    if (reduceMotion) {
      checkScale.value = targetScale;
      checkOpacity.value = targetOpacity;
      iconScale.value = 1;
      return;
    }
    checkScale.value = withSpring(targetScale, selected ? SPRING_FLICK : SPRING_SNAPPY);
    checkOpacity.value = withSpring(targetOpacity, SPRING_SNAPPY);
    if (selected) {
      iconScale.value = 1.12;
      iconScale.value = withSpring(1, SPRING_SNAPPY);
    } else {
      iconScale.value = withSpring(1, SPRING_SNAPPY);
    }
  }, [checkOpacity, checkScale, iconScale, reduceMotion, selected]);

  const checkStyle = useAnimatedStyle(() => ({
    opacity: checkOpacity.value,
    transform: [{ scale: checkScale.value }],
  }));

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value }],
  }));

  return (
    <PressableScale
      testID={testID}
      accessibilityRole={role}
      accessibilityState={
        role === "checkbox"
          ? { checked: selected }
          : role === "radio"
            ? { checked: selected }
            : { selected }
      }
      aria-checked={role === "button" ? undefined : selected}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      style={{
        alignItems: "center",
        backgroundColor: selected ? selectedBg : palette.bgSoft,
        borderColor: selected ? selectedBg : palette.border,
        borderRadius: radii.lg,
        borderWidth: 1,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 60,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
      }}
    >
      {leadingIcon ? (
        <Animated.View
          style={[
            {
              alignItems: "center",
              height: 28,
              justifyContent: "center",
              width: 28,
            },
            iconStyle,
          ]}
        >
          <AppSymbol
            name={leadingIcon}
            size={20}
            color={selected ? selectedFg : palette.textSecondary}
          />
        </Animated.View>
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: selected ? palette.white : palette.surface,
            borderColor: selected ? palette.white : palette.border,
            borderRadius: radii.pill,
            borderWidth: 1.5,
            height: 24,
            justifyContent: "center",
            width: 24,
          }}
        >
          <Animated.View style={checkStyle}>
            <AppSymbol name="checkmark" fallback={Check} size={14} color={selectedBg} />
          </Animated.View>
        </View>
      )}

      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold" style={{ color: selected ? selectedFg : palette.text }}>
          {label}
        </AppText>
        {description ? (
          <AppText
            variant="micro"
            style={{ color: selected ? palette.inverseTextSecondary : palette.textSecondary }}
          >
            {description}
          </AppText>
        ) : null}
      </View>

      {leadingIcon ? (
        <Animated.View
          style={[
            {
              alignItems: "center",
              height: 24,
              justifyContent: "center",
              width: 24,
            },
            checkStyle,
          ]}
        >
          <AppSymbol name="checkmark" fallback={Check} size={18} color={selectedFg} />
        </Animated.View>
      ) : null}
    </PressableScale>
  );
}
