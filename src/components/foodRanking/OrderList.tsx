import { View } from "react-native";

import { AppSymbol, AppText, IconButton, ListRow, Medal, type MedalPlace } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";

/** The dishes placed so far, each with buttons to move it up or down one place. */
export function OrderList({
  posts,
  foodType,
  onMove,
}: {
  /** Best first. */
  posts: readonly Bite[];
  foodType: string;
  onMove: (postId: string, step: -1 | 1) => void;
}) {
  const { palette } = useHungryTheme();
  return (
    <View testID="rank-order-list">
      {posts.map((post, index) => {
        const { title, place } = rankedDishName(post, foodType);
        return (
          <ListRow
            key={post.id}
            first={index === 0}
            title={title}
            subtitle={place}
            leading={
              <View style={{ alignItems: "center", justifyContent: "center", width: 36 }}>
                {index < 3 ? (
                  <Medal place={(index + 1) as MedalPlace} size={36} />
                ) : (
                  <AppText variant="bodyBold" tone="secondary">
                    {index + 1}
                  </AppText>
                )}
              </View>
            }
            trailing={
              <View style={{ flexDirection: "row" }}>
                <IconButton
                  variant="ghost"
                  size={44}
                  disabled={index === 0}
                  icon={<AppSymbol name="chevronUp" size={18} color={palette.text} />}
                  accessibilityLabel={`Move ${title} up`}
                  onPress={() => onMove(post.id, -1)}
                  testID={`move-up-${post.id}`}
                />
                <IconButton
                  variant="ghost"
                  size={44}
                  disabled={index === posts.length - 1}
                  icon={<AppSymbol name="chevronDown" size={18} color={palette.text} />}
                  accessibilityLabel={`Move ${title} down`}
                  onPress={() => onMove(post.id, 1)}
                  testID={`move-down-${post.id}`}
                />
              </View>
            }
          />
        );
      })}
    </View>
  );
}
