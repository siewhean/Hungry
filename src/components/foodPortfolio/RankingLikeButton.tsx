import { Pressable } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import type { Bite } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useHungryTheme } from "@/theme";

type Props = {
  post: Pick<Bite, "id" | "authorId" | "dishName">;
  /** Where a guest lands after signing in to like. */
  returnTo: { userId: string; userName?: string };
};

/**
 * The heart and its count on one ranked dish. On your own ranking it only shows how many people
 * liked the dish, and nothing at all while that is zero.
 */
export function RankingLikeButton({ post, returnTo }: Props) {
  const { palette, spacing } = useHungryTheme();
  const requireAccount = useRequireAccount();
  const viewerId = useProfileStore((state) => state.profile.id);
  const liked = useSocialStore((state) => Boolean(state.interactions[post.id]?.liked));
  const count = useSocialStore((state) => state.interactions[post.id]?.likeCount ?? 0);
  const toggleLike = useSocialStore((state) => state.toggleLike);
  const isOwn = post.authorId === viewerId;
  const dish = post.dishName?.trim() || "this dish";
  const countWords = count === 1 ? "1 like" : `${count} likes`;

  if (isOwn && count === 0) return null;
  const content = (
    <>
      <AppSymbol
        name={liked || isOwn ? "saved" : "save"}
        size={18}
        color={liked ? palette.orange : palette.textSecondary}
      />
      {count > 0 ? (
        <AppText variant="bodySmall" tone="secondary" style={{ fontWeight: "700" }}>
          {count}
        </AppText>
      ) : null}
    </>
  );
  return (
    <Pressable
      accessible
      accessibilityRole={isOwn ? "text" : "button"}
      accessibilityLabel={
        isOwn ? `${countWords} on ${dish}` : `${liked ? "Unlike" : "Like"} ${dish}, ${countWords}`
      }
      accessibilityState={isOwn ? undefined : { selected: liked }}
      disabled={isOwn}
      onPress={() => {
        if (requireAccount("Sign in to like dishes", { name: "FoodRanking", params: returnTo })) {
          toggleLike(post.id);
        }
      }}
      testID={`ranking-like-${post.id}`}
      style={{
        alignItems: "center",
        flexDirection: "row",
        gap: spacing[1],
        justifyContent: "center",
        minHeight: 44,
        minWidth: 44,
      }}
    >
      {content}
    </Pressable>
  );
}
