import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { StallLogoMark } from "@/components/stall/StallLogoMark";
import { useHungryTheme } from "@/theme";

type Props = {
  name: string;
  logoUrl?: string;
  width: number;
  /** The band's whole height, status bar area included (the hero starts at the top edge). */
  height: number;
};

/**
 * The hero of a stall with no photo (almost every stall today, and any stall whose photos
 * all failed to load): a brand-tinted band with the stall's logo, or its initials when it
 * has none, instead of a grey box. The band sits under the status bar and pads by the top
 * safe area, so on a phone with a notch or Dynamic Island the logo is never hidden.
 */
export function StallHeroFallback({ name, logoUrl, width, height }: Props) {
  const { palette, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      // One announcement for the band: the logo inside is hidden so "unavailable" is not read twice.
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${name} photo unavailable`}
      style={{
        alignItems: "center",
        backgroundColor: palette.orangeLight,
        height,
        justifyContent: "center",
        paddingTop: insets.top,
        width,
      }}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <StallLogoMark
          logoUrl={logoUrl}
          name={name}
          size={Math.max(48, Math.min(96, height - insets.top - spacing[6]))}
        />
      </View>
    </View>
  );
}
