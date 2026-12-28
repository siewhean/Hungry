import { View } from "react-native";

import { useHungryTheme } from "@/theme";
import { AppSymbol } from "./AppSymbol";

type Props = {
  size?: number;
  /** Off for a star that was not given: a grey outline. */
  lit?: boolean;
  testID?: string;
};

/**
 * The one rating star in the app: yellow with a darker edge, so it is easy to see on white and on
 * a dark page. The words or number beside it carry the meaning, so it is silent to screen readers.
 */
export function RatingStar({ size = 14, lit = true, testID }: Props) {
  const { palette } = useHungryTheme();
  if (!lit) {
    return <AppSymbol name="ratingEmpty" size={size} color={palette.textMuted} testID={testID} />;
  }
  return (
    <View testID={testID} style={{ height: size, width: size }}>
      <AppSymbol name="rating" size={size} color={palette.starFill} />
      <View style={{ left: 0, position: "absolute", top: 0 }}>
        <AppSymbol name="ratingEmpty" size={size} color={palette.starStroke} weight="regular" />
      </View>
    </View>
  );
}
