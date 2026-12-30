import React, { useState, useCallback, useRef } from "react";
import { View, StyleSheet, type ViewStyle } from "react-native";
import { Check, Edit2, RefreshCw, X } from "@/components/ui/appSymbolIcons";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";

import {
  AccessibleImage,
  AppText,
  Button,
  EmptyState,
  Screen,
  Skeleton,
  Badge,
} from "@/components/ui";
import { useHungryTheme } from "@/theme";
import { useMerchantStore, getActiveOutlet } from "@/store/useMerchantStore";
import { getHungryService } from "@/lib/services/serviceProvider";
import { reportError } from "@/lib/monitoring/reportError";
import { useMerchantDialog } from "@/features/merchant/useMerchantDialog";
import type { OCRDishDraft } from "@/types/domain";
import type { MerchantTabParamList } from "@/app/navigation/navigationTypes";

type NavigationProp = NativeStackNavigationProp<MerchantTabParamList, "OCRDrafts">;

export function OCRDraftScreen() {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const tagRow: ViewStyle = {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing[1],
    marginBottom: spacing[3],
  };
  const navigation = useNavigation<NavigationProp>();
  const activeOutlet = useMerchantStore(getActiveOutlet);
  const { showAlert, dialog } = useMerchantDialog();

  const [drafts, setDrafts] = useState<OCRDishDraft[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const busyDraftIds = useRef(new Set<string>());

  const loadDrafts = useCallback(async () => {
    setError(null);
    setIsLoading(true);

    if (!activeOutlet) {
      setDrafts([]);
      setError("No active outlet selected for menu scan.");
      setIsLoading(false);
      return;
    }

    try {
      const data = await getHungryService().merchant.getOCRDrafts(activeOutlet.id);
      setDrafts(data.filter((draft) => draft.status === "pending"));
    } catch (e) {
      reportError(e, { screen: "OCRDraft", action: "load_drafts" });
      setError(e instanceof Error ? e.message : "Failed to load photo drafts.");
    } finally {
      setIsLoading(false);
    }
  }, [activeOutlet]);

  // Reload on focus so a draft saved from the editor drops off the list.
  useFocusEffect(
    useCallback(() => {
      void loadDrafts();
    }, [loadDrafts]),
  );

  if (error) {
    return (
      <Screen title="Photo drafts">
        <EmptyState
          title="Failed to load photo drafts"
          body="The photo draft list is currently unavailable."
          icon={<X size={40} color={palette.error} />}
          errorMessage={error}
          sendErrorContext="OCR draft list"
          ctaLabel="Retry"
          onPress={loadDrafts}
        />
      </Screen>
    );
  }

  const handleAccept = async (
    draftId: string,
    options: { silent?: boolean } = {},
  ): Promise<boolean> => {
    if (busyDraftIds.current.has(draftId)) return false;
    busyDraftIds.current.add(draftId);
    try {
      await getHungryService().merchant.acceptOCRDraft(draftId);
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
      if (!options.silent) {
        showAlert("Success", "Dish added to your menu.");
      }
      return true;
    } catch (e) {
      reportError(e, { screen: "OCRDraft", action: "accept_draft" });
      if (!options.silent) showAlert("Couldn't accept this draft", "Please try again in a moment.");
      return false;
    } finally {
      busyDraftIds.current.delete(draftId);
    }
  };

  // Nothing is published until the merchant saves the pre-filled editor.
  const handleEditDraft = (draftId: string) => {
    navigation.navigate("DishEditor", { ocrDraftId: draftId });
  };

  const handleReject = async (draftId: string) => {
    try {
      await getHungryService().merchant.rejectOCRDraft(draftId);
      setDrafts((prev) => prev.filter((d) => d.id !== draftId));
    } catch (e) {
      reportError(e, { screen: "OCRDraft", action: "reject_draft" });
      showAlert("Couldn't reject this draft", "Please try again in a moment.");
    }
  };

  const handleBatchAccept = async () => {
    showAlert("Accept all", `Are you sure you want to add ${drafts.length} dishes to your menu?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Accept all",
        onPress: async () => {
          const draftIds = drafts
            .map((draft) => draft.id)
            .filter((id) => !busyDraftIds.current.has(id));
          if (draftIds.length === 0) return;
          let acceptedIds: string[] = [];
          // Count only the drafts this batch sent; drafts already being accepted on their own
          // are not failures of this batch.
          let failed = draftIds.length;
          draftIds.forEach((id) => busyDraftIds.current.add(id));
          try {
            const result = await getHungryService().merchant.acceptOCRDrafts(draftIds);
            acceptedIds = result.acceptedIds;
            failed = draftIds.length - acceptedIds.length;
          } catch (e) {
            // Every draft stays listed so the merchant can try again.
            reportError(e, { screen: "OCRDraft", action: "accept_all_drafts" });
          } finally {
            draftIds.forEach((id) => busyDraftIds.current.delete(id));
          }
          const accepted = new Set(acceptedIds);
          setDrafts((prev) => prev.filter((d) => !accepted.has(d.id)));
          const added = draftIds.length - failed;
          if (failed === 0) {
            showAlert("Success", `${added} ${added === 1 ? "dish" : "dishes"} added to your menu.`);
          } else {
            showAlert(
              "Some drafts were not added",
              `${added} added, ${failed} failed. The failed drafts are still listed so you can try again.`,
            );
          }
        },
      },
    ]);
  };

  return (
    <Screen title="Photo drafts">
      <View style={{ gap: spacing[4], width: "100%" }}>
        <View
          style={{
            backgroundColor: palette.infoSoft,
            padding: spacing[4],
            borderRadius: componentRadii.card,
          }}
        >
          <AppText variant="bodyBold" style={{ color: palette.infoText }}>
            Review extracted dishes
          </AppText>
          <AppText variant="bodySmall" style={{ color: palette.infoText, marginTop: 4 }}>
            Dishes found in your menu photos are listed here. Review them before adding them to your
            menu.
          </AppText>
        </View>

        <View style={{ flexDirection: "row", gap: spacing[2] }}>
          <Button
            label="Add manually"
            variant="primary"
            style={{ flex: 1 }}
            onPress={() => navigation.navigate("DishEditor")}
            leftIcon={<Edit2 size={16} color={palette.textOnPrimary} />}
          />
          <Button
            label="Refresh scans"
            variant="secondary"
            style={{ flex: 1 }}
            onPress={loadDrafts}
            leftIcon={<RefreshCw size={16} color={palette.textSecondary} />}
          />
        </View>

        {drafts.length > 0 && (
          <Button
            label={`Accept all (${drafts.length})`}
            variant="secondary"
            onPress={handleBatchAccept}
          />
        )}

        {isLoading && drafts.length === 0 ? (
          <View style={{ gap: spacing[3] }}>
            <Skeleton width="100%" height={120} borderRadius={componentRadii.card} />
            <Skeleton width="100%" height={120} borderRadius={componentRadii.card} />
          </View>
        ) : drafts.length === 0 && !isLoading ? (
          <View style={[styles.emptyContainer, { padding: spacing[8], marginTop: spacing[8] }]}>
            <Check size={48} color={palette.success} />
            <AppText variant="bodyBold" style={{ marginTop: spacing[3] }}>
              All caught up!
            </AppText>
            <AppText variant="bodySmall" tone="muted" style={{ marginTop: 4 }}>
              No pending photo drafts to review.
            </AppText>
          </View>
        ) : (
          drafts.map((draft) => (
            <View
              key={draft.id}
              style={[
                styles.draftCard,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                  borderRadius: componentRadii.card,
                  padding: spacing[4],
                },
              ]}
            >
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  marginBottom: spacing[3],
                }}
              >
                <View>
                  <AppText variant="bodyBold">{draft.name}</AppText>
                  {typeof draft.price === "number" && draft.price > 0 ? (
                    <AppText variant="body" style={{ color: palette.orangeText }}>
                      S${draft.price.toFixed(2)}
                    </AppText>
                  ) : null}
                </View>
                <Badge
                  label={`${Math.round(draft.confidence * 100)}% match`}
                  tone={draft.confidence > 0.8 ? "success" : "warning"}
                />
              </View>

              {draft.sourcePhotoUrl ? (
                <AccessibleImage
                  source={{ uri: draft.sourcePhotoUrl }}
                  style={[
                    styles.sourceImage,
                    { borderRadius: componentRadii.card, marginBottom: spacing[3] },
                  ]}
                  accessibilityLabel={`${draft.name} source menu photo`}
                />
              ) : null}

              {draft.suggestedDescription ? (
                <AppText variant="bodySmall" tone="muted" style={{ marginBottom: spacing[3] }}>
                  {draft.suggestedDescription}
                </AppText>
              ) : null}

              {draft.suggestedTasteTags && draft.suggestedTasteTags.length > 0 && (
                <View style={tagRow}>
                  {draft.suggestedTasteTags.slice(0, 4).map((tag) => (
                    <Badge key={tag} label={tag} />
                  ))}
                </View>
              )}

              {draft.suggestedDietaryTags && draft.suggestedDietaryTags.length > 0 && (
                <View style={tagRow}>
                  {draft.suggestedDietaryTags.slice(0, 4).map((tag) => (
                    <Badge key={tag} label={tag.replace(/_/g, "-")} />
                  ))}
                </View>
              )}

              <Button
                label="Edit before adding"
                variant="secondary"
                fullWidth
                onPress={() => handleEditDraft(draft.id)}
                leftIcon={<Edit2 size={16} color={palette.textSecondary} />}
                style={{ marginBottom: spacing[2] }}
              />

              <View style={{ flexDirection: "row", gap: spacing[2] }}>
                <Button
                  label="Reject"
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={() => handleReject(draft.id)}
                  leftIcon={<X size={16} color={palette.textSecondary} />}
                />
                <Button
                  label="Accept"
                  variant="primary"
                  style={{ flex: 1 }}
                  onPress={() => handleAccept(draft.id)}
                  leftIcon={<Check size={16} color={palette.textOnPrimary} />}
                />
              </View>
            </View>
          ))
        )}
      </View>
      {dialog}
    </Screen>
  );
}

const styles = StyleSheet.create({
  draftCard: {
    borderWidth: 1,
  },
  sourceImage: {
    width: "100%",
    height: 160,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
  },
});
