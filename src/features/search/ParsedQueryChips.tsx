import { View } from "react-native";

import { SearchFilterPill } from "@/components/search/SearchFilterPill";
import type { ParsedQueryPart } from "@/features/search/queryParser";
import { useHungryTheme } from "@/theme";

/**
 * The filters read out of a typed search ("halal laksa under $5" -> Halal, Under S$5). Tapping one
 * removes it, and its words go back to being plain search text. They look like any other chosen
 * filter and sit in the results header's filter row, so they never take a line of their own.
 */
export function ParsedQueryChips({
  onRemove,
  parts,
}: {
  onRemove: (part: ParsedQueryPart) => void;
  parts: readonly ParsedQueryPart[];
}) {
  const { spacing } = useHungryTheme();
  if (parts.length === 0) return null;
  return (
    <View
      accessibilityLabel="Filters from your search"
      style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}
      testID="search-parsed-chips"
    >
      {parts.map((part) => (
        <SearchFilterPill
          key={part.key}
          label={part.label}
          accessibilityLabel={`${part.label}, from your search. Remove it to search for "${part.source}" as text`}
          selected
          onPress={() => onRemove(part)}
        />
      ))}
    </View>
  );
}
