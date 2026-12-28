import { Pressable, View } from "react-native";

import { AppText } from "@/components/ui";
import { TOP_SCORE } from "@/features/foodRanking/foodRanking";
import { selectHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

const SCORES = Array.from({ length: TOP_SCORE }, (_, index) => index + 1);

/** Five dots for each thing scored; tapping the score it already has clears it. */
export function ScorePicker({
  labels,
  scores,
  onScore,
  testID,
}: {
  labels: readonly string[];
  scores?: readonly number[];
  onScore: (label: number, score: number) => void;
  testID?: string;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View testID={testID}>
      {labels.map((label, index) => {
        const given = scores?.[index] ?? 0;
        return (
          <View key={label} style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
            <AppText variant="bodySmallBold" numberOfLines={1} style={{ flex: 1 }}>
              {label}
            </AppText>
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel={label}
              style={{ flexDirection: "row" }}
            >
              {SCORES.map((score) => (
                <Pressable
                  key={score}
                  accessibilityRole="radio"
                  accessibilityLabel={`${label}, ${score} out of ${TOP_SCORE}`}
                  accessibilityState={{ checked: given === score }}
                  aria-checked={given === score}
                  onPress={() => {
                    selectHaptic();
                    onScore(index, score);
                  }}
                  style={{ alignItems: "center", height: 44, justifyContent: "center", width: 36 }}
                  testID={testID ? `${testID}-${index}-${score}` : undefined}
                >
                  <View
                    style={{
                      alignItems: "center",
                      backgroundColor: score <= given ? palette.orange : palette.pillFill,
                      borderRadius: radii.pill,
                      height: 28,
                      justifyContent: "center",
                      width: 28,
                    }}
                  >
                    <AppText
                      variant="micro"
                      style={{
                        color: score <= given ? palette.white : palette.textSecondary,
                        fontWeight: "700",
                      }}
                    >
                      {score}
                    </AppText>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
