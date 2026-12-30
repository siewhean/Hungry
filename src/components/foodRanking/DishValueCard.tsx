import type { ReactNode } from "react";
import { View } from "react-native";

import { AppText } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { PostTile } from "./PostTile";

/** One ranked dish and the controls that say something about it: advice, scores or a group. */
export function DishValueCard({
  post,
  place,
  foodType,
  children,
}: {
  post: Bite;
  place: number;
  foodType: string;
  children: ReactNode;
}) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const { title, place: where } = rankedDishName(post, foodType);
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderRadius: componentRadii.card,
        borderWidth: 1,
        gap: spacing[2],
        padding: spacing[3],
      }}
      testID={`dish-value-${post.id}`}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
        <View
          style={{ borderRadius: componentRadii.card, height: 64, overflow: "hidden", width: 64 }}
        >
          <PostTile post={post} label="" showCaption={false} place={place} badgeSize={34} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyBold" numberOfLines={1}>
            {title}
          </AppText>
          {where ? (
            <AppText variant="bodySmall" tone="secondary" numberOfLines={1}>
              {where}
            </AppText>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  );
}
