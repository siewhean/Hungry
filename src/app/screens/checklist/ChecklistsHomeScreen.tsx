import React, { useCallback, useEffect, useState } from "react";
import { View, FlatList, Pressable, StyleSheet } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChecklistCard } from "@/components/checklist";
import { useShallow } from "zustand/react/shallow";
import { resolveListItemCount } from "@/features/checklistPortfolio/listLabels";
import { runListMutation } from "@/features/checklistPortfolio/runListMutation";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { useChecklistStore } from "@/store/useChecklistStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useUIStore } from "@/store/useUIStore";
import { AppText, Button } from "@/components/ui";
import { useHungryTheme } from "@/theme";
import type { ProfileStackParamList } from "@/app/navigation/navigationTypes";
import type { Checklist } from "@/types/domain";
import { AppSymbol } from "@/components/ui/AppSymbol";

type NavigationProp = NativeStackNavigationProp<ProfileStackParamList, "ChecklistsHome">;

export function ChecklistsHomeScreen() {
  const navigation = useNavigation<NavigationProp>();
  const theme = useHungryTheme();
  const { checklists, items, isLoaded, loadChecklists, createChecklist } = useChecklistStore(
    useShallow((state) => ({
      checklists: state.checklists,
      items: state.items,
      isLoaded: state.isLoaded,
      loadChecklists: state.loadChecklists,
      createChecklist: state.createChecklist,
    })),
  );
  const { isAuthenticated } = useSessionStore();
  const [isCreating, setIsCreating] = useState(false);
  // A failed first load shows an error with Retry instead of "Loading..." forever.
  const [loadFailed, setLoadFailed] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const insets = useSafeAreaInsets();
  const topSpacing = Math.max(insets.top, theme.spacing[4]);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      return await loadChecklists();
    } catch (error) {
      console.error("Failed to load checklists:", error);
      trackAnalyticsEvent("list_load_failed", { list_kind: "checklist" });
      setLoadFailed(true);
      return false;
    }
  }, [loadChecklists]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    const fresh = await load();
    setIsRefreshing(false);
    // The saved cards stay; say that they were not refreshed.
    if (!fresh) {
      useUIStore
        .getState()
        .showToast({ message: "Couldn't refresh your checklists. Try again.", tone: "error" });
    }
  }, [load]);

  useEffect(() => {
    if (isAuthenticated && !isLoaded) {
      void load();
    }
  }, [isAuthenticated, isLoaded, load]);

  const handleCreateChecklist = async () => {
    setIsCreating(true);
    // Opens the new checklist right away so it can be named there; a failure is shown.
    let created: Checklist | undefined;
    const ok = await runListMutation(
      async () => {
        created = await createChecklist("New Checklist");
      },
      { failure: "Couldn't create the checklist." },
    );
    setIsCreating(false);
    if (ok && created) navigation.navigate("ChecklistDetail", { checklistId: created.id });
  };

  // Back stays on screen while the lists load or fail to: the stack has no header of its own.
  const renderHeader = (canCreate: boolean) => (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Go back"
        onPress={() => navigation.goBack()}
        style={styles.backButton}
      >
        <AppSymbol name="back" size={22} weight="medium" color={theme.palette.text} />
      </Pressable>
      <AppText variant="h2" style={{ flex: 1 }}>
        My checklists
      </AppText>
      {canCreate ? (
        <Button
          label="Create"
          onPress={handleCreateChecklist}
          disabled={isCreating}
          variant="primary"
          size="sm"
          fullWidth={false}
        />
      ) : null}
    </View>
  );

  if (!isAuthenticated) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.palette.bg, paddingTop: topSpacing }]}
      >
        {renderHeader(false)}
        <AppText variant="body" style={styles.emptyText}>
          Sign in to create checklists
        </AppText>
      </View>
    );
  }

  if (!isLoaded) {
    return (
      <View
        style={[styles.container, { backgroundColor: theme.palette.bg, paddingTop: topSpacing }]}
      >
        {renderHeader(false)}
        {loadFailed ? (
          <View style={styles.emptyState}>
            <AppText variant="h3" style={styles.emptyTitle}>
              {"Couldn't load your checklists"}
            </AppText>
            <AppText variant="body" style={styles.emptyText}>
              Check your connection and try again.
            </AppText>
            <Button label="Retry" onPress={() => void load()} variant="secondary" />
          </View>
        ) : (
          <AppText variant="body" style={styles.emptyText}>
            Loading...
          </AppText>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.palette.bg, paddingTop: topSpacing }]}>
      {renderHeader(true)}

      {checklists.length === 0 ? (
        <View style={styles.emptyState}>
          <AppText variant="h3" style={styles.emptyTitle}>
            No checklists yet
          </AppText>
          <AppText variant="body" style={styles.emptyText}>
            Create your first checklist to track dishes and stalls you want to try
          </AppText>
          <Button
            label="Create checklist"
            onPress={handleCreateChecklist}
            disabled={isCreating}
            variant="primary"
            style={styles.emptyButton}
          />
        </View>
      ) : (
        <FlatList
          data={checklists}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ChecklistCard
              checklist={item}
              itemCount={resolveListItemCount(item, items[item.id])}
              triedCount={items[item.id]?.filter((entry) => Boolean(entry.triedAt)).length}
              onPress={() => navigation.navigate("ChecklistDetail", { checklistId: item.id })}
            />
          )}
          contentContainerStyle={styles.listContent}
          refreshing={isRefreshing}
          onRefresh={() => void refresh()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    padding: 16,
  },
  backButton: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 32,
  },
  emptyTitle: {
    marginBottom: 8,
  },
  emptyText: {
    textAlign: "center",
    marginBottom: 24,
  },
  emptyButton: {
    minWidth: 200,
  },
  listContent: {
    padding: 16,
    gap: 12,
  },
});
