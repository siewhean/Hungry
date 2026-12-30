import { View } from "react-native";
import { Check } from "@/components/ui/appSymbolIcons";

import { AppSymbol, AppText, PressableScale, type AppSymbolName } from "@/components/ui";
import { selectHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

type Props = {
  label: string;
  description?: string;
  leadingIcon?: AppSymbolName;
  selected: boolean;
  onPress: () => void;
  role?: "radio" | "checkbox" | "button";
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
};

/**
 * Full-width Cloey-style selectable option row: soft surface at rest, inverting to crisp dark
 * fill with white checkmark when selected.
 */
export function OnboardingOptionRow({
  label,
  description,
  leadingIcon,
  selected,
  onPress,
  role = "radio",
  accessibilityLabel,
  accessibilityHint,
  testID,
}: Props) {
  const { colorScheme, palette, radii, spacing } = useHungryTheme();
  const selectedBg = colorScheme === "dark" ? palette.orange : palette.navy;
  const selectedFg = palette.white;

  return (
    <PressableScale
      testID={testID}
      accessibilityRole={role}
      accessibilityState={
        role === "checkbox"
          ? { checked: selected }
          : role === "radio"
            ? { checked: selected }
            : { selected }
      }
      aria-checked={role === "button" ? undefined : selected}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      onPress={() => {
        selectHaptic();
        onPress();
      }}
      style={{
        alignItems: "center",
        backgroundColor: selected ? selectedBg : palette.bgSoft,
        borderColor: selected ? selectedBg : palette.border,
        borderRadius: radii.lg,
        borderWidth: 1,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: 60,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
      }}
    >
      {leadingIcon ? (
        <View
          style={{
            alignItems: "center",
            height: 28,
            justifyContent: "center",
            width: 28,
          }}
        >
          <AppSymbol
            name={leadingIcon}
            size={20}
            color={selected ? selectedFg : palette.textSecondary}
          />
        </View>
      ) : (
        <View
          style={{
            alignItems: "center",
            backgroundColor: selected ? palette.white : palette.surface,
            borderColor: selected ? palette.white : palette.border,
            borderRadius: radii.pill,
            borderWidth: 1.5,
            height: 24,
            justifyContent: "center",
            width: 24,
          }}
        >
          {selected ? (
            <AppSymbol name="checkmark" fallback={Check} size={14} color={selectedBg} />
          ) : null}
        </View>
      )}

      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold" style={{ color: selected ? selectedFg : palette.text }}>
          {label}
        </AppText>
        {description ? (
          <AppText
            variant="micro"
            style={{ color: selected ? palette.inverseTextSecondary : palette.textSecondary }}
          >
            {description}
          </AppText>
        ) : null}
      </View>

      {leadingIcon ? (
        <View
          style={{
            alignItems: "center",
            height: 24,
            justifyContent: "center",
            width: 24,
          }}
        >
          {selected ? (
            <AppSymbol name="checkmark" fallback={Check} size={18} color={selectedFg} />
          ) : null}
        </View>
      ) : null}
    </PressableScale>
  );
}
