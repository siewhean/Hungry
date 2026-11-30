import type { StyleProp, ViewStyle } from "react-native";

import { AppSymbol, PressableScale } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface Props {
  accessibilityLabel: string;
  onPress: () => void;
  size?: 48 | 56;
  style?: StyleProp<ViewStyle>;
}

export function PostIconButton({ accessibilityLabel, onPress, size = 48, style }: Props) {
  const { palette, radii, shadows } = useHungryTheme();

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[
        shadows.floating,
        {
          alignItems: "center",
          backgroundColor: palette.orangeControl,
          borderRadius: radii.pill,
          height: size,
          justifyContent: "center",
          width: size,
        },
        style,
      ]}
    >
      <AppSymbol name="compose" size={size === 56 ? 25 : 22} color={palette.textOnPrimary} />
    </PressableScale>
  );
}
