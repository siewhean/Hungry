import { View, type StyleProp, type ViewStyle } from "react-native";

import { AccessibleImage } from "@/components/ui";
import { tasteSliderFoodImage } from "@/features/onboarding/tasteSliderFoods";

type Props = {
  /** One of the top-down plates in tasteSliderFoods.ts. */
  slug: string;
  size: number;
  style?: StyleProp<ViewStyle>;
};

/** One plate seen from above. Decorative: the words beside it always say what it shows. */
export function Plate({ slug, size, style }: Props) {
  const source = tasteSliderFoodImage(slug);
  if (!source) return null;
  return (
    <View
      style={[
        {
          borderRadius: size / 2,
          boxShadow: "0 6px 14px rgba(26, 46, 68, 0.18)",
          height: size,
          width: size,
        },
        style,
      ]}
    >
      <AccessibleImage
        decorative
        contentFit="contain"
        source={source}
        style={{ height: size, width: size }}
      />
    </View>
  );
}
