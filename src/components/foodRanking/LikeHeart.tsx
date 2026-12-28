import { Pressable, type StyleProp, type ViewStyle } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { useHungryTheme } from "@/theme";

/** Where every ranking card keeps its heart. */
export const LIKE_CORNER: ViewStyle = { bottom: 0, position: "absolute", right: 4 };

/**
 * A heart and its count, always at the bottom right of a card. On your own card it only shows how
 * many people liked it, and nothing at all while that is zero.
 */
export function LikeHeart({
  count,
  liked,
  isOwn,
  subject,
  onPress,
  style,
  testID,
}: {
  count: number;
  liked: boolean;
  isOwn: boolean;
  /** What is liked, for a screen reader: "Laksa at 328 Katong". */
  subject: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { palette, spacing } = useHungryTheme();
  if (isOwn && count === 0) return null;
  const countWords = count === 1 ? "1 like" : `${count} likes`;
  return (
    <Pressable
      accessible
      accessibilityRole={isOwn ? "text" : "button"}
      accessibilityLabel={
        isOwn
          ? `${countWords} on ${subject}`
          : `${liked ? "Unlike" : "Like"} ${subject}, ${countWords}`
      }
      accessibilityState={isOwn ? undefined : { selected: liked }}
      disabled={isOwn}
      onPress={onPress}
      testID={testID}
      style={[
        {
          alignItems: "center",
          flexDirection: "row",
          gap: spacing[1],
          justifyContent: "flex-end",
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: spacing[2],
        },
        style,
      ]}
    >
      <AppSymbol
        name={liked || isOwn ? "saved" : "save"}
        size={20}
        color={liked ? palette.orange : palette.textSecondary}
      />
      {count > 0 ? (
        <AppText variant="bodySmall" tone="secondary" style={{ fontWeight: "700" }}>
          {count}
        </AppText>
      ) : null}
    </Pressable>
  );
}
