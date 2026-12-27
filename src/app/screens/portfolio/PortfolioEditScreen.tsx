import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useShallow } from "zustand/react/shallow";

import type { ProfileStackParamList } from "@/app/navigation/navigationTypes";
import { PortfolioTypeSelector, PortfolioVisibilitySelector } from "@/components/portfolio";
import { AppText, Button, Card, Input } from "@/components/ui";
import {
  PORTFOLIO_NAME_MAX_LENGTH,
  PORTFOLIO_TEXT_MAX_LENGTH,
} from "@/features/checklistPortfolio/listLabels";
import {
  listErrorMessage,
  listLoadStateForError,
  type ListLoadState,
} from "@/features/checklistPortfolio/listLoadState";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import type { PortfolioCreateInput } from "@/lib/services/types";
import type { Portfolio, PortfolioType, PortfolioVisibility } from "@/types/domain";
import { reportError } from "@/lib/monitoring/reportError";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<ProfileStackParamList, "PortfolioEdit">;

export function PortfolioEditScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const portfolioId = route.params.portfolioId;
  const { portfolios, refreshPortfolio, updatePortfolio, conflicts, clearConflict } =
    usePortfolioStore(
      useShallow((state) => ({
        portfolios: state.portfolios,
        refreshPortfolio: state.refreshPortfolio,
        updatePortfolio: state.updatePortfolio,
        conflicts: state.conflicts,
        clearConflict: state.clearConflict,
      })),
    );
  const portfolio = portfolios.find((entry) => entry.id === portfolioId);
  const conflict = conflicts[portfolioId];
  const [name, setName] = useState(portfolio?.name ?? "");
  const [description, setDescription] = useState(portfolio?.description ?? "");
  const [type, setType] = useState<PortfolioType>(portfolio?.type ?? "recommendation");
  const [visibility, setVisibility] = useState<PortfolioVisibility>(
    portfolio?.visibility ?? "private",
  );
  const [isSaving, setIsSaving] = useState(false);
  const [loadState, setLoadState] = useState<ListLoadState>(portfolio ? "ready" : "loading");
  // The version of the list the form was last filled from. A field that still matches it has not
  // been edited, so it follows a newer version; an edited field keeps the person's typing.
  const base = useRef<Portfolio | undefined>(portfolio);

  useEffect(() => {
    let mounted = true;
    // Load just this list: an unfiltered, capped read could miss it.
    void refreshPortfolio(portfolioId)
      .then(() => mounted && setLoadState("ready"))
      .catch((error) => {
        console.error("Failed to load list:", error);
        reportError(error, { screen: "PortfolioEditScreen", action: "load_list" });
        if (mounted) setLoadState(listLoadStateForError(error));
      });
    return () => {
      mounted = false;
    };
  }, [portfolioId, refreshPortfolio]);

  useEffect(() => {
    if (!portfolio) return;
    const previous = base.current?.id === portfolio.id ? base.current : undefined;
    base.current = portfolio;
    const latest = <T,>(before: T | undefined, now: T) => {
      return (current: T) => (!previous || current === before ? now : current);
    };
    setName(latest(previous?.name, portfolio.name));
    setDescription(latest(previous && (previous.description ?? ""), portfolio.description ?? ""));
    setType(latest(previous?.type, portfolio.type));
    setVisibility(latest(previous?.visibility, portfolio.visibility));
  }, [portfolio]);

  function takeLatest() {
    if (!portfolio) return;
    setName(portfolio.name);
    setDescription(portfolio.description ?? "");
    setType(portfolio.type);
    setVisibility(portfolio.visibility);
    clearConflict(portfolioId);
  }

  async function save() {
    if (!portfolio || conflict || !name.trim()) return;
    setIsSaving(true);
    try {
      // Only what the person changed is sent, so a save never puts back an older value of a
      // field they did not touch. An emptied description is sent as "" to clear it.
      const updates: Partial<PortfolioCreateInput> = {};
      if (name.trim() !== portfolio.name) updates.name = name.trim();
      if (description.trim() !== (portfolio.description ?? "")) {
        updates.description = description.trim();
      }
      if (type !== portfolio.type) updates.type = type;
      if (visibility !== portfolio.visibility) updates.visibility = visibility;
      if (Object.keys(updates).length > 0) await updatePortfolio(portfolio.id, updates);
      navigation.goBack();
    } catch (error) {
      reportError(error, { screen: "PortfolioEditScreen", action: "update_list" });
      useUIStore.getState().showToast({
        message: listErrorMessage(error, "Please refresh and try again."),
        tone: "error",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: palette.bg }}
      contentContainerStyle={[
        styles.content,
        {
          gap: spacing[4],
          padding: spacing[4],
          paddingTop: Math.max(insets.top, spacing[4]),
          paddingBottom: Math.max(insets.bottom + spacing[6], spacing[12]),
        },
      ]}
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
          <AppText variant="h1">Edit list</AppText>
          <AppText variant="bodySmall" tone="secondary">
            Update the title, type, and who can see it.
          </AppText>
        </View>
      </View>

      {!portfolio || loadState === "missing" ? (
        <Card>
          <AppText variant="h3">
            {loadState === "loading"
              ? "Loading list…"
              : loadState === "error"
                ? "Couldn't load this list"
                : "List not found"}
          </AppText>
          {loadState === "error" ? (
            <Button
              label="Retry"
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => {
                setLoadState("loading");
                void refreshPortfolio(portfolioId)
                  .then(() => setLoadState("ready"))
                  .catch((error) => setLoadState(listLoadStateForError(error)));
              }}
            />
          ) : null}
        </Card>
      ) : (
        <>
          {conflict ? (
            <Card>
              <AppText variant="bodyBold">This list changed somewhere else</AppText>
              <AppText variant="bodySmall" tone="secondary">
                Your edits are still below and are not saved yet. Everything you did not edit now
                shows the newest version. Choose what to keep before you save.
              </AppText>
              <Button label="Use the newest version" size="sm" onPress={takeLatest} />
              <Button
                label="Keep my edits"
                size="sm"
                variant="secondary"
                onPress={() => clearConflict(portfolioId)}
              />
            </Card>
          ) : null}
          <Card>
            <Input
              label="Title"
              value={name}
              onChangeText={setName}
              maxLength={PORTFOLIO_NAME_MAX_LENGTH}
            />
            <Input
              label="Description"
              value={description}
              onChangeText={setDescription}
              maxLength={PORTFOLIO_TEXT_MAX_LENGTH}
              multiline
            />
          </Card>
          <Card>
            <AppText variant="bodyBold">Type</AppText>
            <PortfolioTypeSelector value={type} onChange={setType} />
          </Card>
          <Card>
            <AppText variant="bodyBold">Who can see it</AppText>
            <PortfolioVisibilitySelector value={visibility} onChange={setVisibility} />
          </Card>
          <Button
            label="Save changes"
            loading={isSaving}
            disabled={!name.trim() || Boolean(conflict)}
            onPress={save}
          />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: 48,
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
