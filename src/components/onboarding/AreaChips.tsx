import { useMemo, useState } from "react";
import { View } from "react-native";

import {
  POPULAR_SINGAPORE_AREAS,
  SORTED_SINGAPORE_AREAS,
  type SingaporeArea,
} from "@/app/screens/onboarding/singaporeAreas";
import { AppText, Chip, Input } from "@/components/ui";
import { matchAreas } from "@/features/location/areaSearch";
import { MAX_USUAL_AREAS } from "@/store/useOnboardingAnswersStore";
import { useHungryTheme } from "@/theme";

type Props = {
  /** Ids of the picked areas. */
  selected: readonly string[];
  /** Returns false when the area was refused because the list is full. */
  onToggle: (area: SingaporeArea) => boolean;
};

/** A search box with area chips under it, for picking the places someone usually eats. */
export function AreaChips({ selected, onToggle }: Props) {
  const { spacing } = useHungryTheme();
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const byId = useMemo(() => new Map(SORTED_SINGAPORE_AREAS.map((area) => [area.id, area])), []);

  const searching = query.trim().length > 0;
  const shown = searching ? matchAreas(query, SORTED_SINGAPORE_AREAS) : POPULAR_SINGAPORE_AREAS;
  // An area picked earlier stays on screen even when it is not in the list being shown.
  const picked = selected
    .map((id) => byId.get(id))
    .filter(
      (area): area is SingaporeArea => Boolean(area) && !shown.some((s) => s.id === area!.id),
    );

  return (
    <View style={{ gap: spacing[3] }}>
      <Input
        label="Search an area"
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setNotice(null);
        }}
        placeholder="Tampines, Jurong East..."
        autoCorrect={false}
        returnKeyType="search"
      />
      <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
        {[...picked, ...shown].map((area) => (
          <Chip
            key={area.id}
            label={area.name}
            accessibilityLabel={`Area ${area.name}`}
            selected={selected.includes(area.id)}
            onPress={() =>
              setNotice(
                onToggle(area) ? null : `Pick up to ${MAX_USUAL_AREAS}. Tap one to swap it.`,
              )
            }
          />
        ))}
      </View>
      {searching && shown.length === 0 ? (
        <AppText variant="bodySmall" tone="secondary">
          No area matches that. Try another word.
        </AppText>
      ) : null}
      {notice ? (
        <AppText variant="bodySmall" accessibilityLiveRegion="polite">
          {notice}
        </AppText>
      ) : null}
    </View>
  );
}
