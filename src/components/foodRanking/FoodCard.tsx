import { Pressable, View } from "react-native";

import { AppText, medalName } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import type { RankedFood } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { LIKE_CORNER } from "./LikeHeart";
import { PostTile } from "./PostTile";
import { FoodLikeButton } from "./RankingLikeButtons";

/** One food on a Food Portfolio: its medal winners' photos, who took gold, and the heart. */
export function FoodCard({
  food,
  ownerId,
  ownerName,
  onPress,
}: {
  food: RankedFood;
  ownerId: string;
  ownerName?: string;
  onPress: () => void;
}) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const [first, ...others] = food.top;
  if (!first) return null;
  const winner = `${medalName(first.place) ?? `Number ${first.place}`}: ${
    rankedDishName(first.post, food.foodType).title
  }`;
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        overflow: "hidden",
      }}
      testID={`food-card-${food.foodType}`}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${food.foodType}, ${food.dishCount} ranked. ${winner}`}
        accessibilityHint="Opens this ranking"
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}
      >
        <View style={{ flexDirection: "row", gap: 3, height: 176 }}>
          <View style={{ flex: 1.75 }}>
            <PostTile
              post={first.post}
              label=""
              showCaption={false}
              place={first.place}
              badgeSize={56}
            />
          </View>
          {others.length > 0 ? (
            <View style={{ flex: 1, gap: 3 }}>
              {others.map(({ post, place }) => (
                <View key={post.id} style={{ flex: 1 }}>
                  <PostTile post={post} label="" showCaption={false} place={place} badgeSize={42} />
                </View>
              ))}
            </View>
          ) : null}
        </View>
        <View style={{ paddingLeft: spacing[4], paddingRight: 84, paddingVertical: spacing[2.5] }}>
          <AppText variant="h3" numberOfLines={1}>
            {food.foodType}
          </AppText>
          <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
            {winner}
          </AppText>
        </View>
      </Pressable>
      <FoodLikeButton
        food={food}
        ownerId={ownerId}
        returnTo={{ userId: ownerId, userName: ownerName, foodType: food.foodType }}
        style={LIKE_CORNER}
      />
    </View>
  );
}
