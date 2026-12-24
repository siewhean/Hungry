import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Plus } from "@/components/ui/appSymbolIcons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { ProfileStackParamList } from "@/app/navigation/navigationTypes";
import { ChecklistItemRow } from "@/components/checklist";
import { AppText, Button, Card, Input } from "@/components/ui";
import { runListMutation } from "@/features/checklistPortfolio/runListMutation";
import { useItemLabelsState } from "@/features/checklistPortfolio/useItemLabels";
import { useShallow } from "zustand/react/shallow";
import { useChecklistStore } from "@/store/useChecklistStore";
import { useHungryTheme } from "@/theme";
import type { ChecklistItem } from "@/types/domain";
import { AppSymbol } from "@/components/ui/AppSymbol";
import { reportError } from "@/lib/monitoring/reportError";

type Props = NativeStackScreenProps<ProfileStackParamList, "ChecklistDetail">;

const EMPTY_CHECKLIST_ITEMS: ChecklistItem[] = [];

function formatChecklistItemLabel(
  item: ChecklistItem,
  labels: Record<string, string>,
  labelsLoaded: boolean,
) {
  if (item.customText) return item.customText;
  // Until the name lookup finishes, say so instead of flashing "Deleted dish".
  if (item.dishId) return labels[item.dishId] ?? (labelsLoaded ? "Deleted dish" : "Loading…");
  if (item.stallId) return labels[item.stallId] ?? (labelsLoaded ? "Deleted stall" : "Loading…");
  return "Checklist item";
}

export function ChecklistDetailScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const checklistId = route.params.checklistId;
  const {
    checklists,
    items,
    loadChecklists,
    loadChecklistItems,
    updateChecklist,
    markItemTried,
    deleteItem,
    reorderItems,
  } = useChecklistStore(
    useShallow((state) => ({
      checklists: state.checklists,
      items: state.items,
      loadChecklists: state.loadChecklists,
      loadChecklistItems: state.loadChecklistItems,
      updateChecklist: state.updateChecklist,
      markItemTried: state.markItemTried,
      deleteItem: state.deleteItem,
      reorderItems: state.reorderItems,
    })),
  );
  const checklist = checklists.find((entry) => entry.id === checklistId);
  // Stable fallback: a new [] each render re-ran effects keyed on the items (render loop).
  const checklistItems = items[checklistId] ?? EMPTY_CHECKLIST_ITEMS;
  const [draftName, setDraftName] = useState(checklist?.name ?? "");
  const insets = useSafeAreaInsets();
  const topSpacing = Math.max(insets.top, spacing[4]);

  useEffect(() => {
    void loadChecklists().catch((error) =>
      reportError(error, { screen: "ChecklistDetail", action: "load_checklists" }),
    );
    void loadChecklistItems(checklistId).catch((error) =>
      reportError(error, { screen: "ChecklistDetail", action: "load_checklist_items" }),
    );
  }, [checklistId, loadChecklistItems, loadChecklists]);

  useEffect(() => {
    setDraftName(checklist?.name ?? "");
  }, [checklist?.name]);

  const { labels, isLoaded: labelsLoaded } = useItemLabelsState(checklistItems);

  const triedCount = useMemo(
    () => checklistItems.filter((item) => Boolean(item.triedAt)).length,
    [checklistItems],
  );

  const saveName = useCallback(async () => {
    if (!checklist) return;
    const nextName = draftName.trim();
    if (!nextName || nextName === checklist.name) return;
    const saved = await runListMutation(() => updateChecklist(checklist.id, nextName), {
      failure: "Couldn't save the checklist name.",
    });
    if (!saved) setDraftName(checklist.name);
  }, [checklist, draftName, updateChecklist]);

  const moveItem = useCallback(
    async (itemId: string, direction: -1 | 1) => {
      const currentIndex = checklistItems.findIndex((item) => item.id === itemId);
      const nextIndex = currentIndex + direction;
      if (currentIndex < 0 || nextIndex < 0 || nextIndex >= checklistItems.length) return;
      const nextIds = checklistItems.map((item) => item.id);
      const [movedItem] = nextIds.splice(currentIndex, 1);
      nextIds.splice(nextIndex, 0, movedItem);
      await runListMutation(() => reorderItems(checklistId, nextIds), {
        failure: "Couldn't reorder the checklist.",
      });
    },
    [checklistId, checklistItems, reorderItems],
  );

  if (!checklist) {
    return (
      <View
        style={[
          styles.centered,
          {
            backgroundColor: palette.bg,
            padding: spacing[5],
            paddingTop: Math.max(topSpacing, spacing[5]),
          },
        ]}
      >
        <AppText variant="h2">Checklist not found</AppText>
        <Button
          label="Go back"
          onPress={() => navigation.goBack()}
          style={{ marginTop: spacing[4] }}
        />
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg, paddingTop: topSpacing }}
      contentContainerStyle={[styles.content, { gap: spacing[4], padding: spacing[4] }]}
    >
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
        >
          <AppSymbol name="back" size={22} weight="medium" color={palette.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <AppText variant="h1">Checklist</AppText>
          <AppText variant="bodySmall" tone="secondary">
            {checklistItems.length} item{checklistItems.length === 1 ? "" : "s"} · {triedCount}{" "}
            tried
          </AppText>
        </View>
      </View>

      <Card>
        <Input
          label="Checklist name"
          value={draftName}
          onChangeText={setDraftName}
          onBlur={saveName}
        />
        <View style={styles.actionRow}>
          <Button
            label="Dish"
            size="sm"
            fullWidth={false}
            leftIcon={
              <AppSymbol name="plus" fallback={Plus} size={16} color={palette.textOnOrange} />
            }
            onPress={() =>
              navigation.navigate("ChecklistItemPicker", { checklistId, mode: "dish" })
            }
          />
          <Button
            label="Stall"
            size="sm"
            fullWidth={false}
            variant="secondary"
            onPress={() =>
              navigation.navigate("ChecklistItemPicker", { checklistId, mode: "stall" })
            }
          />
          <Button
            label="Custom"
            size="sm"
            fullWidth={false}
            variant="secondary"
            onPress={() =>
              navigation.navigate("ChecklistItemPicker", { checklistId, mode: "custom" })
            }
          />
        </View>
      </Card>

      {checklistItems.length === 0 ? (
        <Card>
          <AppText variant="h3">Nothing here yet</AppText>
          <AppText variant="body" tone="secondary">
            Add dishes, stalls, or a custom note to plan what you want to try next.
          </AppText>
        </Card>
      ) : (
        checklistItems.map((item, index) => (
          <ChecklistItemRow
            key={item.id}
            item={item}
            label={formatChecklistItemLabel(item, labels, labelsLoaded)}
            index={index}
            totalCount={checklistItems.length}
            onMarkTried={() =>
              void runListMutation(() => markItemTried(item.id, !item.triedAt), {
                failure: item.triedAt ? "Couldn't undo tried." : "Couldn't mark as tried.",
              })
            }
            onMoveUp={() => moveItem(item.id, -1)}
            onMoveDown={() => moveItem(item.id, 1)}
            onDelete={() => {
              Alert.alert("Remove item?", "This removes it from this checklist.", [
                { text: "Cancel", style: "cancel" },
                {
                  text: "Remove",
                  style: "destructive",
                  onPress: () =>
                    void runListMutation(() => deleteItem(item.id, checklistId), {
                      success: "Removed from checklist",
                      failure: "Couldn't remove the item.",
                    }),
                },
              ]);
            }}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  actionRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  centered: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  content: {
    paddingBottom: 120,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  iconButton: {
    alignItems: "center",
    minHeight: 44,
    minWidth: 44,
    justifyContent: "center",
  },
});
