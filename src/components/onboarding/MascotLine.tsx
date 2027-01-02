import { View } from "react-native";

import { Mascot } from "@/components/onboarding/Mascot";
import { TypingText } from "@/components/onboarding/TypingText";
import type { MascotPose } from "@/features/onboarding/mascot";
import { useHungryTheme } from "@/theme";

/** One size on every step, so the headline starts at the same place from page to page. */
export const MASCOT_LINE_SIZE = 64;

type Props = {
  pose: MascotPose;
  reactionKey?: string | number;
  /** Names the line so it types in only the first time the screen is seen. */
  lineId: string;
  text: string;
};

/** The mascot at the left and its line at the right, as on every question screen. */
export function MascotLine({ pose, lineId, text, reactionKey }: Props) {
  const { spacing } = useHungryTheme();
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
      <Mascot pose={pose} reactionKey={reactionKey} size={MASCOT_LINE_SIZE} />
      <View style={{ flex: 1 }}>
        <TypingText variant="displaySm" lineId={lineId} text={text} />
      </View>
    </View>
  );
}
