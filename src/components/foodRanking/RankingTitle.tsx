import { View } from "react-native";

import { AppText } from "@/components/ui";
import { ownerWords, rankingTitle } from "@/features/foodRanking/foodRanking";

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
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={rankingTitle(ownerName, isSelf, subject)}
      style={{ flexDirection: "row", gap: 5, justifyContent: "center", width: "100%" }}
      testID="ranking-title"
    >
      {owner ? (
        <AppText variant="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
          {owner}
        </AppText>
      ) : null}
      {/* A food's own name can be long too ("Hainanese chicken rice set"), so it may shrink. */}
      <AppText
        variant="h3"
        numberOfLines={1}
        style={{ flexShrink: subject === "Food Portfolio" ? 0 : 1 }}
      >
        {subject}
      </AppText>
    </View>
  );
}
