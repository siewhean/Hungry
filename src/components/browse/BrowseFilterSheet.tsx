import type { ReactNode, RefObject } from "react";
import { View } from "react-native";
import { BottomSheetScrollView, type BottomSheetModal } from "@gorhom/bottom-sheet";

import { AppText, BottomSheet, Button } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface BrowseFilterSheetProps {
  sheetRef: RefObject<BottomSheetModal | null>;
  title?: string;
  onReset?: () => void;
  onApply?: () => void;
  children: ReactNode;
}

/** Shared filter & sort sheet container across SearchResults, QuickBites, and Browse screens. */
export function BrowseFilterSheet({
  sheetRef,
  title = "Filters & Sort",
  onReset,
  onApply,
  children,
}: BrowseFilterSheetProps) {
  const { spacing } = useHungryTheme();

  return (
    <BottomSheet ref={sheetRef} accessibilityLabel={title} snapPoints={["85%"]}>
      <BottomSheetScrollView contentContainerStyle={{ gap: spacing[4], padding: spacing[4] }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <AppText variant="h2">{title}</AppText>
          {onReset ? (
            <Button fullWidth={false} label="Reset" size="sm" variant="ghost" onPress={onReset} />
          ) : null}
        </View>
        {children}
        {onApply ? <Button label="Show results" onPress={onApply} /> : null}
      </BottomSheetScrollView>
    </BottomSheet>
  );
}
