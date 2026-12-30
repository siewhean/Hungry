import { View } from "react-native";

import { RatingStar } from "@/components/ui/RatingStar";

/** Read-only stars for a review, one accessible element ("Rated 4 out of 5"). */
export function ReviewStars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={`Rated ${rating} out of 5`}
      style={{ alignItems: "center", flexDirection: "row", gap: 2 }}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <RatingStar key={index} size={size} lit={index < rating} />
      ))}
    </View>
  );
}
