import { View } from "react-native";

import { formatDietaryFlag, orderDietaryFlags } from "@/features/detail/dietaryLabels";
import { useHungryTheme } from "@/theme";
import { Badge } from "../ui";

interface DietaryFlagChipsProps {
  flags: readonly string[];
  /** Optional per-flag suffix, e.g. a stall summary's "3 dishes". */
  detailByFlag?: Record<string, string>;
}

/** Labelled dietary needs; halal is green because it decides who can eat here. */
export function DietaryFlagChips({ flags, detailByFlag }: DietaryFlagChipsProps) {
  const { spacing } = useHungryTheme();
  const ordered = orderDietaryFlags(flags);
  if (ordered.length === 0) return null;
  return (
    <View
      accessibilityRole="list"
      accessibilityLabel="Dietary labels"
      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[2] }}
    >
      {ordered.map((flag) => {
        const detail = detailByFlag?.[flag];
        const label = detail ? `${formatDietaryFlag(flag)} · ${detail}` : formatDietaryFlag(flag);
        return (
          <Badge
            key={flag}
            label={label}
            accessibilityLabel={label}
            tone={flag === "halal" ? "success" : "neutral"}
          />
        );
      })}
    </View>
  );
}
