import { useState } from "react";
import { View } from "react-native";

import { OnboardingFrame } from "@/components/onboarding/OnboardingFrame";
import { AppText, Button, Chip, Input } from "@/components/ui";
import { matchAreas } from "@/features/location/areaSearch";
import { useHungryTheme } from "@/theme";
import { OnboardingHeader } from "./OnboardingHeader";
import {
  POPULAR_SINGAPORE_AREAS,
  SORTED_SINGAPORE_AREAS,
  type SingaporeArea,
} from "./singaporeAreas";

const PRICE_CHOICES = [
  { label: "Any price", value: undefined },
  { label: "Up to S$5", value: 5 },
];

/** "Look around first": a guest picks where to eat and what to pay, then goes straight to Home. */
export function GuestAreaChoice({
  onBack,
  onChoose,
}: {
  onBack: () => void;
  onChoose: (area: SingaporeArea, budget: number | undefined) => void;
}) {
  const { spacing } = useHungryTheme();
  const [area, setArea] = useState<SingaporeArea>(POPULAR_SINGAPORE_AREAS[0]!);
  const [budget, setBudget] = useState<number>();
  const [query, setQuery] = useState("");
  const searching = query.trim().length > 0;
  const matches = searching ? matchAreas(query, SORTED_SINGAPORE_AREAS) : POPULAR_SINGAPORE_AREAS;
  // The picked area stays in sight even when it is not in the list being shown.
  const shown = matches.some(({ id }) => id === area.id) ? matches : [area, ...matches];
  const chipRow = { columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" } as const;

  return (
    <OnboardingFrame
      onBack={onBack}
      footer={<Button label="Continue" onPress={() => onChoose(area, budget)} />}
    >
      <OnboardingHeader
        title="Where would you like to eat?"
        subtitle="You can change this any time on Home."
      />
      <Input
        label="Search an area"
        value={query}
        onChangeText={setQuery}
        placeholder="Tampines, Jurong East..."
        autoCorrect={false}
        returnKeyType="search"
      />
      <View accessibilityRole="radiogroup" accessibilityLabel="Area" style={chipRow}>
        {shown.map((option) => (
          <Chip
            key={option.id}
            label={option.name}
            accessibilityRole="radio"
            selected={option.id === area.id}
            onPress={() => setArea(option)}
          />
        ))}
      </View>
      {searching && matches.length === 0 ? (
        <AppText variant="bodySmall" tone="secondary" accessibilityLiveRegion="polite">
          No area matches that. Try another word.
        </AppText>
      ) : null}
      <View>
        <AppText variant="bodyBold">Price per dish</AppText>
        <View accessibilityRole="radiogroup" accessibilityLabel="Price per dish" style={chipRow}>
          {PRICE_CHOICES.map(({ label, value }) => (
            <Chip
              key={label}
              label={label}
              accessibilityRole="radio"
              selected={budget === value}
              onPress={() => setBudget(value)}
            />
          ))}
        </View>
      </View>
    </OnboardingFrame>
  );
}
