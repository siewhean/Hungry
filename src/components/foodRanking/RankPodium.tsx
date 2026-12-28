import { View } from "react-native";

import { AppText, Medal, medalName, type MedalPlace } from "@/components/ui";
import { rankedDishName } from "@/features/foodRanking/foodRanking";
import type { Bite } from "@/lib/services/types";
import { useHungryTheme } from "@/theme";
import { PostTile } from "./PostTile";

const STEPS: readonly { place: MedalPlace; height: number; medal: number; flex: number }[] = [
  { place: 2, height: 96, medal: 44, flex: 1 },
  { place: 1, height: 124, medal: 54, flex: 1.2 },
  { place: 3, height: 80, medal: 44, flex: 1 },
];

/** The first three dishes chosen so far: silver, gold, bronze, with a dashed space for the rest. */
export function RankPodium({ posts, foodType }: { posts: readonly Bite[]; foodType: string }) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "flex-end",
        backgroundColor: palette.pillFill,
        borderRadius: componentRadii.card,
        flexDirection: "row",
        gap: spacing[2],
        padding: spacing[3],
      }}
      testID="rank-podium"
    >
      {STEPS.map(({ place, height, medal, flex }) => {
        const post = posts[place - 1];
        const name = medalName(place) ?? "";
        const label = post ? rankedDishName(post, foodType).title : name;
        return (
          <View
            key={place}
            accessible
            accessibilityLabel={post ? `${name}: ${label}` : `${name} is empty`}
            style={{ alignItems: "center", flex }}
            testID={`podium-${place}`}
          >
            <View
              style={{
                borderColor: post ? "transparent" : palette.textMuted,
                borderRadius: componentRadii.card,
                borderStyle: post ? "solid" : "dashed",
                borderWidth: post ? 0 : 1.5,
                height,
                overflow: "hidden",
                width: "100%",
              }}
            >
              {post ? (
                <PostTile post={post} label="" showCaption={false} />
              ) : (
                <View style={{ alignItems: "center", flex: 1, justifyContent: "center" }}>
                  <Medal place={place} size={medal} empty />
                </View>
              )}
            </View>
            {/* A won medal hangs over the photo's edge. */}
            <View style={post ? { marginTop: -medal * 0.62 } : { height: medal * 0.38 }}>
              {post ? <Medal place={place} size={medal} /> : null}
            </View>
            <AppText
              variant="micro"
              numberOfLines={1}
              tone={post ? undefined : "secondary"}
              style={{ fontWeight: "700", textAlign: "center" }}
            >
              {label}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}
