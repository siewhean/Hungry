import { Pressable, StyleSheet, View } from "react-native";

import { AppSymbol, AppText } from "@/components/ui";
import { ThumbsDown, ThumbsUp } from "@/components/ui/appSymbolIcons";
import type { DishReason } from "@/features/detail/dishReason";
import { useHungryTheme } from "@/theme";

type Props = {
  /** What can honestly be said about this dish and this diner; null when there is nothing. */
  reason: DishReason | null;
  liked: boolean;
  disliked: boolean;
  onLike: () => void;
  onDislike: () => void;
};

/**
 * Why a dish suits the diner, or what this kind of dish tastes like, with the two buttons that
 * teach Hungry. With nothing true to say only the buttons show, under a plain question.
 */
export function DishReasonCard({ reason, liked, disliked, onLike, onDislike }: Props) {
  const { colorScheme, componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const warning = reason?.kind === "avoid";
  const personal = reason?.kind === "personal";
  const buttons = [
    {
      id: "like",
      label: liked ? "Liked" : "Sounds good",
      symbol: "hand.thumbsup",
      fallback: ThumbsUp,
      active: liked,
      background: palette.orangeControl,
      foreground: palette.textOnOrange,
      onPress: onLike,
    },
    {
      id: "dislike",
      label: disliked ? "Disliked (undo)" : "Not for me",
      symbol: "hand.thumbsdown",
      fallback: ThumbsDown,
      active: disliked,
      background: palette.text,
      foreground: palette.surface,
      onPress: onDislike,
    },
  ] as const;

  return (
    <View
      testID={reason ? "dish-palate-recommendation" : "dish-preference-question"}
      style={[
        {
          backgroundColor: !personal
            ? palette.bgSoft
            : colorScheme === "dark"
              ? palette.surfaceRaised
              : palette.orangeLight,
          borderColor: personal ? palette.orangeControl : palette.border,
          borderRadius: radii.xl,
          borderWidth: StyleSheet.hairlineWidth,
          gap: spacing[3],
          padding: spacing[4],
        },
        componentCornerCurve,
      ]}
    >
      <View style={{ gap: spacing[1] }}>
        <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
          {reason ? (
            <AppSymbol
              name="tasteFingerprint"
              size={18}
              color={warning ? palette.textMuted : palette.orange}
            />
          ) : null}
          <AppText variant={reason ? "h3" : "bodySmallBold"} style={{ flex: 1 }}>
            {reason ? reason.title : "Is this your kind of dish?"}
          </AppText>
          {reason?.matchPercent !== undefined ? (
            <AppText
              variant="bodySmall"
              style={{
                color: warning ? palette.textSecondary : palette.orangeText,
                fontWeight: "800",
              }}
            >
              {`${reason.matchPercent}% match`}
            </AppText>
          ) : null}
        </View>
        {reason?.body ? (
          <AppText variant="bodySmall" tone="secondary">
            {reason.body}
          </AppText>
        ) : null}
      </View>

      {reason && reason.tastes.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing[3] }}>
          {reason.tastes.map((taste) => (
            <View key={taste.label} style={{ flexGrow: 1, gap: spacing[1], minWidth: 80 }}>
              <AppText variant="bodySmallBold" numberOfLines={1}>
                {taste.label}
              </AppText>
              <View
                style={{
                  backgroundColor: palette.surface,
                  borderRadius: radii.pill,
                  height: 4,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    backgroundColor: warning ? palette.textMuted : palette.orangeControl,
                    borderRadius: radii.pill,
                    height: "100%",
                    width: `${Math.round(taste.fill * 100)}%`,
                  }}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        {buttons.map((button) => {
          const color = button.active ? button.foreground : palette.text;
          return (
            <Pressable
              key={button.id}
              testID={`dish-feedback-${button.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: button.active }}
              onPress={button.onPress}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: button.active ? button.background : palette.surface,
                borderColor: button.active ? button.background : palette.border,
                borderRadius: radii.pill,
                borderWidth: 1,
                flex: 1,
                flexDirection: "row",
                gap: spacing[1],
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.85 : 1,
                paddingHorizontal: spacing[1],
              })}
            >
              <AppSymbol name={button.symbol} fallback={button.fallback} size={14} color={color} />
              <AppText variant="micro" numberOfLines={1} style={{ color, fontWeight: "700" }}>
                {button.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>

      {reason?.note ? (
        <AppText variant="micro" tone="secondary">
          {reason.note}
        </AppText>
      ) : null}
    </View>
  );
}
