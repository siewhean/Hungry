import { useEffect, useRef, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";

import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { foodWords } from "@/features/foodRanking/foodRanking";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { Bite, RankedFood } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useSocialStore } from "@/store/useSocialStore";
import { useUIStore } from "@/store/useUIStore";
import { LikeHeart } from "./LikeHeart";

/** Where a guest lands after signing in to like. */
type ReturnTo = { userId: string; userName?: string; foodType?: string };

/** The heart on one ranked dish: a like on its post, shared with every other place it shows. */
export function DishLikeButton({
  post,
  returnTo,
  style,
}: {
  post: Pick<Bite, "id" | "authorId" | "dishName">;
  returnTo: ReturnTo;
  style?: StyleProp<ViewStyle>;
}) {
  const requireAccount = useRequireAccount();
  const viewerId = useProfileStore((state) => state.profile.id);
  const liked = useSocialStore((state) => Boolean(state.interactions[post.id]?.liked));
  const count = useSocialStore((state) => state.interactions[post.id]?.likeCount ?? 0);
  const toggleLike = useSocialStore((state) => state.toggleLike);
  return (
    <LikeHeart
      count={count}
      liked={liked}
      isOwn={post.authorId === viewerId}
      subject={post.dishName?.trim() || "this dish"}
      onPress={() => {
        if (requireAccount("Sign in to like dishes", { name: "FoodRanking", params: returnTo })) {
          toggleLike(post.id);
        }
      }}
      style={style}
      testID={`ranking-like-${post.id}`}
    />
  );
}

/** The heart on a whole food: a like on that person's ranking of it. */
export function FoodLikeButton({
  food,
  ownerId,
  returnTo,
  style,
}: {
  food: Pick<RankedFood, "foodType" | "likeCount" | "viewerHasLiked">;
  ownerId: string;
  returnTo: ReturnTo;
  style?: StyleProp<ViewStyle>;
}) {
  const requireAccount = useRequireAccount();
  const viewerId = useProfileStore((state) => state.profile.id);
  const showToast = useUIStore((state) => state.showToast);
  const [shown, setShown] = useState({ liked: food.viewerHasLiked, count: food.likeCount });
  // Quick taps send one request at a time, and always end on what the heart shows.
  const wanted = useRef(food.viewerHasLiked);
  const sending = useRef(false);
  useEffect(() => {
    if (sending.current) return;
    wanted.current = food.viewerHasLiked;
    setShown({ liked: food.viewerHasLiked, count: food.likeCount });
  }, [food.likeCount, food.viewerHasLiked]);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    let saved = shown;
    try {
      let asked: boolean;
      do {
        asked = wanted.current;
        const result = await getHungryService().foodRanking.setLike(ownerId, food.foodType, asked);
        saved = { liked: result.liked, count: result.likeCount };
      } while (asked !== wanted.current);
    } catch (error) {
      reportError(error, { screen: "FoodRanking", action: "like_food" });
      showToast({ message: "Couldn't save your like. Try again.", tone: "error" });
      wanted.current = saved.liked;
    } finally {
      sending.current = false;
      setShown(saved);
    }
  };

  const press = () => {
    wanted.current = !wanted.current;
    const liked = wanted.current;
    setShown((current) => ({
      liked,
      count: Math.max(0, current.count + (liked ? 1 : 0) - (current.liked ? 1 : 0)),
    }));
    void send();
  };

  return (
    <LikeHeart
      count={shown.count}
      liked={shown.liked}
      isOwn={ownerId === viewerId}
      subject={`${foodWords(food.foodType)} ranking`}
      onPress={() => {
        if (requireAccount("Sign in to like rankings", { name: "FoodRanking", params: returnTo })) {
          press();
        }
      }}
      style={style}
      testID={`food-like-${foodWords(food.foodType).replace(/\s+/g, "-")}`}
    />
  );
}
