import { View } from "react-native";

import { BaoAvatarStill } from "@/components/mascot/BaoMascot";
import { Plate } from "@/components/onboarding/Plate";
import { AppText, Card } from "@/components/ui";
import {
  MEAL_LABELS,
  formatMealTime,
  pushTimeFor,
  type MealKey,
} from "@/features/onboarding/mealTimes";
import { useHungryTheme } from "@/theme";

type Props = {
  meal: MealKey;
  /** When the person usually eats; the notification shows the earlier time it is sent. */
  time: string;
  /** Named in the line when the area is known. */
  areaName?: string;
};

/** An example of the meal-pick notification, drawn the way a phone shows one. */
export function SampleNotification({ meal, time, areaName }: Props) {
  const { palette, radii, spacing } = useHungryTheme();
  const sentAt = formatMealTime(pushTimeFor(time));
  const mealName = MEAL_LABELS[meal].toLowerCase();
  const line = areaName
    ? `A dish for ${mealName} near ${areaName}, picked for your taste.`
    : `A dish for ${mealName}, picked for your taste.`;
  return (
    <Card
      accessible
      accessibilityLabel={`Example notification at ${sentAt}: ${line}`}
      style={{ borderRadius: radii.lg, padding: spacing[3] }}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.orangeLight,
            borderRadius: radii.md,
            height: 44,
            justifyContent: "center",
            width: 44,
          }}
        >
          <BaoAvatarStill size={38} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyBold">{`Hungry · ${sentAt}`}</AppText>
          <AppText variant="bodySmall" tone="secondary">
            {line}
          </AppText>
        </View>
        <Plate slug={meal === "dinner" ? "satay" : "spice-chicken-rice"} size={44} />
      </View>
    </Card>
  );
}
