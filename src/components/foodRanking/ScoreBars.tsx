import { View } from "react-native";

import { AppText } from "@/components/ui";
import { TOP_SCORE } from "@/features/foodRanking/foodRanking";
import { useHungryTheme } from "@/theme";

/** A dish's scores in a style, one bar for each thing scored. */
export function ScoreBars({ labels, scores }: { labels: string[]; scores?: number[] }) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View style={{ paddingTop: spacing[0.5] }}>
      {labels.map((label, index) => {
        const score = scores?.[index] ?? 0;
        return (
          <View
            key={label}
            accessible
            accessibilityLabel={
              score > 0 ? `${label}, ${score} out of ${TOP_SCORE}` : `${label}, not scored`
            }
            style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
          >
            <AppText variant="micro" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
              {label}
            </AppText>
            <View
              style={{ backgroundColor: palette.pillFill, borderRadius: radii.pill, flex: 1.2 }}
            >
              <View
                style={{
                  backgroundColor: palette.orange,
                  borderRadius: radii.pill,
                  height: 7,
                  width: `${(score / TOP_SCORE) * 100}%`,
                }}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}
