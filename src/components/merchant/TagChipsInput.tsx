import React, { useState } from "react";
import { View } from "react-native";

import { AppText, Chip, Input } from "@/components/ui";
import { addTags } from "@/features/merchant/tagSuggestions";
import { useHungryTheme } from "@/theme";

/**
 * Tags as chips: type one and press return (or a comma) to add it, tap a chip to remove it, and
 * tap a suggestion to add it. `suggestions` that are already tags are left out.
 */
export function TagChipsInput({
  tags,
  onChange,
  suggestions = [],
  suggestionsTitle = "Your most used tags",
  placeholder = "Add a tag",
  maxLength,
}: {
  tags: readonly string[];
  onChange: (tags: string[]) => void;
  suggestions?: readonly string[];
  suggestionsTitle?: string;
  placeholder?: string;
  /** The most characters in one tag. */
  maxLength?: number;
}) {
  const { spacing } = useHungryTheme();
  const [draft, setDraft] = useState("");
  const taken = new Set(tags.map((tag) => tag.toLowerCase()));
  const offered = suggestions.filter((tag) => !taken.has(tag.toLowerCase()));

  const commit = (text: string) => {
    onChange(addTags(tags, text.split(",")));
    setDraft("");
  };

  return (
    <View style={{ gap: spacing[2] }}>
      {tags.length > 0 ? (
        <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
          {tags.map((tag) => (
            <Chip
              key={tag}
              label={tag}
              accessibilityLabel={`Remove ${tag}`}
              selected
              removable
              onPress={() => onChange(tags.filter((item) => item !== tag))}
            />
          ))}
        </View>
      ) : null}
      <Input
        accessibilityLabel={placeholder}
        maxLength={maxLength}
        value={draft}
        onChangeText={(text) => (text.includes(",") ? commit(text) : setDraft(text))}
        onSubmitEditing={() => commit(draft)}
        onBlur={() => draft.trim() && commit(draft)}
        placeholder={placeholder}
        returnKeyType="done"
        blurOnSubmit={false}
      />
      {offered.length > 0 ? (
        <View>
          <AppText variant="micro" tone="muted">
            {suggestionsTitle}
          </AppText>
          <View style={{ columnGap: spacing[2], flexDirection: "row", flexWrap: "wrap" }}>
            {offered.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                accessibilityLabel={`Add ${tag}`}
                onPress={() => onChange(addTags(tags, [tag]))}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}
