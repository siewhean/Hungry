import { View } from "react-native";

import { AppText } from "@/components/ui";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { StallRows, type StallAboutRow } from "@/components/detail/StallAboutCard";
import { HoursSymbol, WriteReviewSymbol } from "@/components/stall/stallSymbols";
import { useHungryTheme } from "@/theme";

type Props = {
  /** What the stall lacks, in the order the sentence names it: "menu", "hours", "reviews". */
  missing: readonly ("menu" | "hours" | "reviews")[];
  /** Opens the review composer for this stall. */
  onAddDish?: () => void;
  /** Menu or stall photo upload (a signed-in diner on a phone); left out otherwise. */
  onAddMenuPhoto?: () => void;
  isAddingMenuPhoto?: boolean;
  /** Opens the report page with "opening hours" picked. */
  onAddHours?: () => void;
};

/** "menu", "menu or reviews", "menu, hours or reviews". */
function joinParts(parts: readonly string[]) {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} or ${parts[parts.length - 1]}`;
}

/**
 * One block for a stall that has nothing yet, in place of a "No menu" card, an hours line and
 * a "No reviews" card in a row. Each row asks for one thing the diner may know.
 */
export function StallHelpFillCard({
  missing,
  onAddDish,
  onAddMenuPhoto,
  isAddingMenuPhoto = false,
  onAddHours,
}: Props) {
  const { palette, spacing } = useHungryTheme();
  const rows: StallAboutRow[] = [];
  if (onAddDish) {
    rows.push({
      id: "dish",
      label: "Add a dish you ate",
      icon: <WriteReviewSymbol color={palette.orange} size={20} />,
      accessibilityLabel: "Add a dish you ate",
      onPress: onAddDish,
      testID: "stall-empty-add-dish",
    });
  }
  if (onAddMenuPhoto) {
    const label = isAddingMenuPhoto ? "Uploading..." : "Add a menu photo";
    rows.push({
      id: "menu-photo",
      label,
      icon: <AppSymbol name="camera" color={palette.orange} size={20} />,
      accessibilityLabel: label,
      disabled: isAddingMenuPhoto,
      onPress: onAddMenuPhoto,
    });
  }
  if (onAddHours) {
    rows.push({
      id: "hours",
      label: "Add opening hours",
      icon: <HoursSymbol color={palette.orange} size={20} />,
      accessibilityLabel: "Add opening hours",
      onPress: onAddHours,
    });
  }
  return (
    <View testID="stall-help-fill-card" style={{ gap: spacing[3] }}>
      <View style={{ gap: spacing[1] }}>
        <AppText variant="h2" accessibilityRole="header">
          Been here?
        </AppText>
        <AppText variant="body" tone="secondary">
          {`No ${joinParts(missing)} yet.${rows.length > 0 ? " Help the next diner." : ""}`}
        </AppText>
      </View>
      {rows.length > 0 ? <StallRows rows={rows} /> : null}
    </View>
  );
}
