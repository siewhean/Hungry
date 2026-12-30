import { Pressable, type StyleProp, type ViewStyle } from "react-native";

import { AppText } from "@/components/ui/AppText";
import { useHungryTheme } from "@/theme";

interface FollowPillButtonProps {
  label: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  /** Already following or requested: a quiet surface button instead of the orange call to action. */
  muted?: boolean;
  /** A quiet tinted pill for a list of people, so five rows are not five solid orange slabs. */
  tinted?: boolean;
  minWidth?: number;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** Follow / Following / Requested pill shared by profiles and the follower lists. */
export function FollowPillButton({
  label,
  accessibilityLabel,
  accessibilityHint,
  muted = false,
  tinted = false,
  minWidth = 78,
  onPress,
  style,
  testID,
}: FollowPillButtonProps) {
  const { componentSizes, palette, radii, spacing } = useHungryTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      // With the 8pt hitSlop the tap target is at least 44pt.
      hitSlop={8}
      onPress={onPress}
      testID={testID}
      style={[
        {
          alignItems: "center",
          backgroundColor: muted ? palette.surface : tinted ? palette.orangeLight : palette.orange,
          borderColor: muted ? palette.border : tinted ? palette.orangeLight : palette.orange,
          borderRadius: radii.pill,
          borderWidth: 1,
          justifyContent: "center",
          minHeight: componentSizes.chip,
          minWidth,
          paddingHorizontal: spacing[3],
        },
        style,
      ]}
    >
      {/* Text on orange uses textOnOrange: white on orange is below 4.5:1 contrast. */}
      <AppText
        variant="micro"
        style={{
          color: muted ? palette.text : tinted ? palette.accentText : palette.textOnOrange,
          fontWeight: "800",
        }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}
