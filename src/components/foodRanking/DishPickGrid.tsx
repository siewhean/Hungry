import { Pressable, View } from "react-native";

import { AppText, medalName } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import { selectHaptic } from "@/lib/haptics";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { PostTile } from "./PostTile";

/** Your dishes of one food, two across. Tapping them in order places them; tapping again undoes. */
export function DishPickGrid({
  posts,
  order,
  foodType,
  onToggle,
}: {
  posts: readonly Bite[];
  /** The ids placed so far, best first. */
  order: readonly string[];
  foodType: string;
  onToggle: (postId: string) => void;
}) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  return (
    <View
      style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}
      testID="dish-pick-grid"
    >
      {posts.map((post) => {
        const place = order.indexOf(post.id) + 1;
        const { title, place: where } = rankedDishName(post, foodType);
        return (
          <Pressable
            key={post.id}
            accessibilityRole="button"
            accessibilityLabel={[
              title,
              where,
              place ? (medalName(place) ?? `Number ${place}`) : undefined,
            ]
              .filter(Boolean)
              .join(", ")}
            accessibilityHint={place ? "Takes it out of the ranking" : "Gives it the next place"}
            accessibilityState={{ selected: place > 0 }}
            onPress={() => {
              selectHaptic();
              onToggle(post.id);
            }}
            style={({ pressed }) => ({
              backgroundColor: palette.surface,
              borderColor: place ? palette.text : palette.border,
              borderRadius: componentRadii.card,
              // Same outer size either way, so nothing moves when a dish is chosen.
              borderWidth: 2,
              marginBottom: spacing[3],
              opacity: pressed ? 0.85 : 1,
              overflow: "hidden",
              width: "48.2%",
            })}
            testID={`pick-${post.id}`}
          >
            <View style={{ height: 124 }}>
              <PostTile post={post} label="" showCaption={false} place={place || undefined} />
            </View>
            <View style={{ paddingHorizontal: spacing[3], paddingVertical: spacing[2] }}>
              <AppText variant="bodySmallBold" numberOfLines={1}>
                {title}
              </AppText>
              <AppText variant="micro" tone="secondary" numberOfLines={1}>
                {where ?? " "}
              </AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
