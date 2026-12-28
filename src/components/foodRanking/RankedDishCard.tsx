import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { AppText, medalName } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import type { RankedDish } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { LIKE_CORNER } from "./LikeHeart";
import { PostTile } from "./PostTile";
import { DishLikeButton } from "./RankingLikeButtons";

/** One dish of a food ranking, with its medal on the photo and its heart at the bottom right. */
export function RankedDishCard({
  dish,
  foodType,
  rank,
  hero = false,
  distance,
  children,
  returnTo,
  onPress,
}: {
  dish: RankedDish;
  foodType: string;
  /** Its place in the view shown; left out where the view has no places. */
  rank?: number;
  /** The big card of a view's first dish. */
  hero?: boolean;
  /** "1.2 km away" */
  distance?: string;
  /** Extra lines, such as the scores of a style. */
  children?: ReactNode;
  returnTo: { userId: string; userName?: string; foodType: string };
  onPress: () => void;
}) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const { title, place } = rankedDishName(dish.post, foodType);
  const where = [place, distance].filter(Boolean).join(", ");
  const rankWords = rank ? (medalName(rank) ?? `Number ${rank}`) : undefined;
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        overflow: "hidden",
      }}
      testID={`ranked-dish-${dish.post.id}`}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[rankWords, title, where, dish.tip].filter(Boolean).join(". ")}
        accessibilityHint="Opens this dish"
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: hero ? "column" : "row",
          minHeight: hero ? undefined : 104,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <View style={hero ? { height: 196 } : { width: 100 }}>
          <PostTile
            post={dish.post}
            label=""
            showCaption={false}
            place={rank}
            badgeSize={hero ? 72 : 46}
          />
        </View>
        <View
          style={{
            flex: hero ? undefined : 1,
            minWidth: 0,
            paddingBottom: hero ? spacing[3] : 40,
            paddingHorizontal: hero ? spacing[4] : spacing[3],
            paddingRight: hero ? 84 : spacing[3],
            paddingTop: spacing[2.5],
          }}
        >
          <AppText variant={hero ? "h3" : "bodyBold"} numberOfLines={hero ? 2 : 1}>
            {title}
          </AppText>
          {where ? (
            <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
              {where}
            </AppText>
          ) : null}
          {dish.tip ? (
            <AppText variant="bodySmall" numberOfLines={2}>
              {dish.tip}
            </AppText>
          ) : null}
          {children}
        </View>
      </Pressable>
      <DishLikeButton post={dish.post} returnTo={returnTo} style={LIKE_CORNER} />
    </View>
  );
}
