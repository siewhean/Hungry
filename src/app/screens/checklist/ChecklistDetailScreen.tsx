import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  failedIds: ReadonlySet<string>,
) {
  if (item.customText) return item.customText;
  // A failed lookup is not a deleted row: say so, and the screen offers a retry.
  const id = item.dishId ?? item.stallId;
  if (id && !labels[id] && failedIds.has(id)) return "Couldn't load name";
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
  const itemsKnown = items[checklistId] !== undefined;
  // A failed or unfinished read must not look like a missing or empty checklist.
  const [headerState, setHeaderState] = useState<"loading" | "error" | "ready">("loading");
  const [itemsFailed, setItemsFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [draftName, setDraftName] = useState(checklist?.name ?? "");
  const insets = useSafeAreaInsets();
  const topSpacing = Math.max(insets.top, spacing[4]);

  useEffect(() => {
    let active = true;
    setHeaderState("loading");
    setItemsFailed(false);
    void loadChecklists()
      .then((fresh) => {
        if (active) setHeaderState(fresh ? "ready" : "error");
      })
      .catch((error) => {
        reportError(error, { screen: "ChecklistDetail", action: "load_checklists" });
        if (active) setHeaderState("error");
      });
    void loadChecklistItems(checklistId).catch((error) => {
      reportError(error, { screen: "ChecklistDetail", action: "load_checklist_items" });
      if (active) setItemsFailed(true);
    });
    return () => {
      active = false;
    };
  }, [checklistId, loadChecklistItems, loadChecklists, reloadKey]);
  const retry = () => setReloadKey((key) => key + 1);

  // Follow the saved name only while the field still shows it: a name typed while an earlier
  // rename was saving stays, ready to be saved next.
  const syncedName = useRef(checklist?.name ?? "");
  useEffect(() => {
    const previous = syncedName.current;
    const next = checklist?.name ?? "";
    syncedName.current = next;
    setDraftName((current) => (current === previous || current.trim() === next ? next : current));
  }, [checklist?.name]);

  const {
    labels,
    isLoaded: labelsLoaded,
    failedIds,
    retry: retryLabels,
  } = useItemLabelsState(checklistItems);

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
    if (!saved) {
      setDraftName((current) => (current.trim() === nextName ? checklist.name : current));
    }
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
        {headerState === "loading" ? (
          <AppText variant="body" tone="secondary">
            Loading checklist...
          </AppText>
        ) : headerState === "error" ? (
          <>
            <AppText variant="h2">{"Couldn't load this checklist"}</AppText>
            <AppText variant="body" tone="secondary" style={{ textAlign: "center" }}>
              Check your connection and try again.
            </AppText>
            <Button label="Retry" onPress={retry} style={{ marginTop: spacing[4] }} />
          </>
        ) : (
          <AppText variant="h2">Checklist not found</AppText>
        )}
        <Button
          label="Go back"
          variant={headerState === "ready" ? "primary" : "secondary"}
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
            {itemsKnown
              ? `${checklistItems.length} item${checklistItems.length === 1 ? "" : "s"} · ${triedCount} tried`
              : " "}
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

      {itemsFailed ? (
        <Card>
          <AppText variant="h3">{"Couldn't load the items"}</AppText>
          <AppText variant="body" tone="secondary">
            Check your connection and try again.
          </AppText>
          <Button label="Retry" variant="secondary" onPress={retry} />
        </Card>
      ) : null}
      {failedIds.size > 0 ? (
        <Card>
          <AppText variant="bodySmall" tone="secondary">
            {"Couldn't load some dish and stall names."}
          </AppText>
          <Button
            label="Retry"
            accessibilityLabel="Retry loading names"
            size="sm"
            fullWidth={false}
            variant="secondary"
            onPress={retryLabels}
          />
        </Card>
      ) : null}
      {!itemsKnown ? (
        itemsFailed ? null : (
          <AppText variant="body" tone="secondary">
            Loading items...
          </AppText>
        )
      ) : checklistItems.length === 0 ? (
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
            label={formatChecklistItemLabel(item, labels, labelsLoaded, failedIds)}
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
