import type { ReactNode } from "react";
import { View } from "react-native";

import { EmptyState, Skeleton } from "@/components/ui";
import { useHungryTheme } from "@/theme";

interface BrowseResultsShellProps {
  isLoading: boolean;
  isEmpty: boolean;
  emptyTitle: string;
  emptyBody: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  children: ReactNode;
}

/** Standardized loading / empty / results shell for browse and search grids. */
export function BrowseResultsShell({
  isLoading,
  isEmpty,
  emptyTitle,
  emptyBody,
  emptyActionLabel,
  onEmptyAction,
  children,
}: BrowseResultsShellProps) {
  const { spacing } = useHungryTheme();

  if (isLoading) {
    return (
      <View style={{ gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[3] }}>
        <Skeleton height={160} />
        <Skeleton height={160} />
      </View>
    );
  }

  if (isEmpty) {
    return (
      <EmptyState
        kind="search"
        title={emptyTitle}
        body={emptyBody}
        ctaLabel={emptyActionLabel}
        onPress={onEmptyAction}
      />
    );
  }

  return <>{children}</>;
}
