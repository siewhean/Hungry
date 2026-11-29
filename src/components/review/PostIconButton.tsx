import type { StyleProp, ViewStyle } from "react-native";

import { AppSymbol, PressableScale } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface Props {
  accessibilityLabel: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export function PostIconButton({ accessibilityLabel, onPress, style }: Props) {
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
          height: 48,
          justifyContent: "center",
          width: 48,
        },
        style,
      ]}
    >
      <AppSymbol name="compose" size={22} color={palette.textOnPrimary} />
    </PressableScale>
  );
}
