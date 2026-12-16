import { type StyleProp, type ViewStyle } from "react-native";

import { useHungryTheme } from "@/theme";

import { AppSymbol, type AppSymbolName } from "./AppSymbol";
import { GlassSurface } from "./GlassSurface";
import { PressableScale } from "./PressableScale";

export interface CircularGlassButtonProps {
  icon: AppSymbolName;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  size?: number;
  iconSize?: number;
  iconColor?: string;
  variant?: "regular" | "elevated";
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Standardized 44x44+ circular Liquid Glass action button with tactile 0.97 scale
 * and Reduce Transparency fallback.
 */
export function CircularGlassButton({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  size,
  iconSize = 20,
  iconColor,
  variant = "elevated",
  disabled = false,
  style,
  testID,
}: CircularGlassButtonProps) {
  const { componentSizes, palette, radii } = useHungryTheme();
  const resolvedSize = Math.max(size ?? componentSizes.touchTarget, componentSizes.touchTarget);

  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      haptic
      onPress={onPress}
      style={[{ width: resolvedSize, height: resolvedSize, borderRadius: radii.pill }, style]}
    >
      <GlassSurface
        variant={variant}
        borderRadius={radii.pill}
        style={{
          width: resolvedSize,
          height: resolvedSize,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <AppSymbol name={icon} size={iconSize} color={iconColor ?? palette.text} />
      </GlassSurface>
    </PressableScale>
  );
}
