import { useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/ui";
import { ownerWords, rankingTitle } from "@/features/foodRanking/foodRanking";

/** The page's edges, the two header buttons and the gaps between. */
const BESIDE_TITLE = 144;

/** "Sarah's Food Portfolio" on one line: a long name is cut, never the words after it. */
export function RankingTitle({
  ownerName,
  isSelf,
  subject = "Food Portfolio",
}: {
  ownerName?: string;
  isSelf: boolean;
  subject?: string;
}) {
  const owner = ownerWords(ownerName, isSelf);
  const length = (owner ? `${owner} ` : "").length + subject.length;
  // The largest size whose words fit between the two buttons, going by its usual letter width.
  const room = useWindowDimensions().width - BESIDE_TITLE;
  const variant = length * 9.6 <= room ? "h3" : length * 8.3 <= room ? "bodyBold" : "bodySmallBold";
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={rankingTitle(ownerName, isSelf, subject)}
      style={{ flexDirection: "row", gap: 5, justifyContent: "center", width: "100%" }}
      testID="ranking-title"
    >
      {owner ? (
        <AppText variant={variant} numberOfLines={1} style={{ flexShrink: 1 }}>
          {owner}
        </AppText>
      ) : null}
      {/* A food's own name can be long too ("Hainanese chicken rice set"), so it may shrink. */}
      <AppText
        variant={variant}
        numberOfLines={1}
        style={{ flexShrink: subject === "Food Portfolio" ? 0 : 1 }}
      >
        {subject}
      </AppText>
    </View>
  );
}
