import { View } from "react-native";

import { useHungryTheme } from "@/theme";
import { AppText } from "./AppText";

interface InlineBannerProps {
  message: string;
  tone?: "info" | "warning" | "error" | "success";
}

export function InlineBanner({ message, tone = "info" }: InlineBannerProps) {
  const { componentCornerCurve, componentRadii, palette, spacing } = useHungryTheme();

  const tones = {
    info: { bg: palette.infoSoft, fg: palette.infoText },
    warning: { bg: palette.warningSoft, fg: palette.warningText },
    error: { bg: palette.errorSoft, fg: palette.errorText },
    success: { bg: palette.successSoft, fg: palette.successText },
  };

  return (
    <View
      style={{
        backgroundColor: tones[tone].bg,
        borderRadius: componentRadii.card,
        borderCurve: componentCornerCurve.borderCurve,
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[3],
      }}
    >
      <AppText tone="secondary" style={{ color: tones[tone].fg }}>
        {message}
      </AppText>
    </View>
  );
}
