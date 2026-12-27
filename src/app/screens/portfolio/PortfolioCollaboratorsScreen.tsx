import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Search } from "@/components/ui/appSymbolIcons";
import { useShallow } from "zustand/react/shallow";

import type { ProfileStackParamList } from "@/app/navigation/navigationTypes";
import { CollaboratorRow, collaboratorName } from "@/components/portfolio";
import { AppText, Avatar, Button, Card, Chip, Dialog, Input } from "@/components/ui";
import { runListMutation } from "@/features/checklistPortfolio/runListMutation";
import { getHungryService } from "@/lib/services/serviceProvider";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";
import type { PortfolioCollaborator, PortfolioCollaboratorRole } from "@/types/domain";
import { reportError } from "@/lib/monitoring/reportError";
import { AppSymbol } from "@/components/ui/AppSymbol";

type Props = NativeStackScreenProps<ProfileStackParamList, "PortfolioCollaborators">;

type FollowedPerson = { userId: string; displayName: string; avatarUrl?: string };

/** The list RPC's page maximum; the picker shows everyone the owner follows. */
const FOLLOWING_PAGE_SIZE = 500;
/** Stops a list that never ends; the pages before it are still shown. */
const FOLLOWING_MAX_PAGES = 20;

async function listEveryoneFollowed(profileId: string): Promise<FollowedPerson[]> {
  const people = new Map<string, FollowedPerson>();
  for (let page = 0; page < FOLLOWING_MAX_PAGES; page += 1) {
    // n-plus-one-ok: offset-paged read, one call per 500 people.
    const rows = await getHungryService().social.listFollowing(profileId, {
      limit: FOLLOWING_PAGE_SIZE,
      offset: page * FOLLOWING_PAGE_SIZE,
    });
    for (const row of rows) people.set(row.userId, row);
    if (rows.length < FOLLOWING_PAGE_SIZE) break;
  }
  return [...people.values()];
}

export function PortfolioCollaboratorsScreen({ navigation, route }: Props) {
  const { palette, spacing } = useHungryTheme();
  const insets = useSafeAreaInsets();
  const portfolioId = route.params.portfolioId;
  const profileId = useProfileStore((state) => state.profile.id);
  const {
    collaborators,
    loadPortfolioCollaborators,
    addCollaborator,
    updateCollaboratorRole,
    removeCollaborator,
  } = usePortfolioStore(
    useShallow((state) => ({
      collaborators: state.collaborators,
      loadPortfolioCollaborators: state.loadPortfolioCollaborators,
      addCollaborator: state.addCollaborator,
      updateCollaboratorRole: state.updateCollaboratorRole,
      removeCollaborator: state.removeCollaborator,
    })),
  );
  const portfolioCollaborators = collaborators[portfolioId] ?? [];

  const [collaboratorsState, setCollaboratorsState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [following, setFollowing] = useState<FollowedPerson[]>([]);
  const [followingState, setFollowingState] = useState<"loading" | "ready" | "error">("loading");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<PortfolioCollaboratorRole>("viewer");
  const [addingUserId, setAddingUserId] = useState<string | null>(null);
  // A Dialog, not Alert.alert: that is a no-op on web.
  const [removing, setRemoving] = useState<PortfolioCollaborator | null>(null);

  const loadCollaborators = useCallback(async () => {
    setCollaboratorsState("loading");
    try {
      await loadPortfolioCollaborators(portfolioId);
      setCollaboratorsState("ready");
    } catch (error) {
      reportError(error, { screen: "PortfolioCollaboratorsScreen", action: "load_collaborators" });
      setCollaboratorsState("error");
    }
  }, [loadPortfolioCollaborators, portfolioId]);

  useEffect(() => {
    void loadCollaborators();
  }, [loadCollaborators]);

  const loadFollowing = useCallback(async () => {
    setFollowingState("loading");
    try {
      const rows = await listEveryoneFollowed(profileId);
      setFollowing(rows.filter((row) => row.userId && row.userId !== profileId));
      setFollowingState("ready");
    } catch (error) {
      reportError(error, { screen: "PortfolioCollaboratorsScreen", action: "load_following" });
      setFollowingState("error");
    }
  }, [profileId]);

  useEffect(() => {
    void loadFollowing();
  }, [loadFollowing]);

  const collaboratorIds = useMemo(
    () => new Set(portfolioCollaborators.map((collaborator) => collaborator.userId)),
    [portfolioCollaborators],
  );
  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return following.filter(
      (person) => !needle || person.displayName.toLowerCase().includes(needle),
    );
  }, [following, query]);

  const handleAdd = async (person: FollowedPerson) => {
    if (addingUserId) return;
    setAddingUserId(person.userId);
    const name = collaboratorName(person);
    await runListMutation(() => addCollaborator(portfolioId, person.userId, role, person), {
      success: `${name} can now ${role === "editor" ? "edit" : "view"} this list`,
      failure: "Couldn't add the collaborator.",
    });
    setAddingUserId(null);
  };

  const confirmRemove = (collaborator: PortfolioCollaborator) => setRemoving(collaborator);

  const header = (
    <View style={{ gap: spacing[4] }}>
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
          <AppText variant="h1">Collaborators</AppText>
          <AppText variant="bodySmall" tone="secondary">
            People who can view or edit this list.
          </AppText>
        </View>
      </View>

      {collaboratorsState === "loading" ? (
        <ActivityIndicator color={palette.orange} />
      ) : collaboratorsState === "error" ? (
        <Card style={{ gap: spacing[2] }}>
          <AppText variant="body" tone="secondary">
            {"Couldn't load this list's collaborators."}
          </AppText>
          <Button
            label="Retry"
            variant="secondary"
            size="sm"
            onPress={() => void loadCollaborators()}
          />
        </Card>
      ) : portfolioCollaborators.length === 0 ? (
        <Card>
          <AppText variant="h3">No collaborators yet</AppText>
          <AppText variant="body" tone="secondary">
            Add people you follow below.
          </AppText>
        </Card>
      ) : (
        portfolioCollaborators.map((collaborator) => (
          <CollaboratorRow
            key={collaborator.id}
            collaborator={collaborator}
            onChangeRole={(nextRole) =>
              void runListMutation(
                () => updateCollaboratorRole(portfolioId, collaborator.userId, nextRole),
                {
                  success: `${collaboratorName(collaborator)} can now ${
                    nextRole === "editor" ? "edit" : "view"
                  } this list`,
                  failure: "Couldn't change the role.",
                },
              )
            }
            onRemove={() => confirmRemove(collaborator)}
          />
        ))
      )}

      {collaboratorsState === "ready" ? (
        <View style={{ gap: spacing[3] }}>
          <AppText variant="h3">Add people you follow</AppText>
          <View style={styles.roleRow}>
            <AppText variant="bodySmall" tone="secondary">
              Add as
            </AppText>
            <Chip
              label="Viewer"
              accessibilityLabel="Add people as viewers"
              selected={role === "viewer"}
              onPress={() => setRole("viewer")}
            />
            <Chip
              label="Editor"
              accessibilityLabel="Add people as editors"
              selected={role === "editor"}
              onPress={() => setRole("editor")}
            />
          </View>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="Search people you follow"
            leftIcon={
              <AppSymbol
                name="magnifyingglass"
                fallback={Search}
                size={18}
                color={palette.textMuted}
              />
            }
            autoCapitalize="none"
            autoCorrect={false}
          />

          {followingState === "loading" ? (
            <ActivityIndicator color={palette.orange} />
          ) : followingState === "error" ? (
            <Card style={{ gap: spacing[2] }}>
              <AppText variant="body" tone="secondary">
                {"Couldn't load the people you follow."}
              </AppText>
              <Button
                label="Retry"
                variant="secondary"
                size="sm"
                onPress={() => void loadFollowing()}
              />
            </Card>
          ) : matches.length === 0 ? (
            <Card>
              <AppText variant="body" tone="secondary">
                {following.length === 0
                  ? "Follow people to add them as collaborators."
                  : "No one you follow matches that name."}
              </AppText>
            </Card>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <>
      {/* One virtualized list: hundreds of followed people must not all render at once. */}
      <FlatList
        style={{
          flex: 1,
          backgroundColor: palette.bg,
        }}
        contentContainerStyle={[
          styles.content,
          {
            gap: spacing[3],
            padding: spacing[4],
            paddingTop: Math.max(insets.top, spacing[4]),
            paddingBottom: Math.max(insets.bottom + spacing[6], spacing[12]),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        ListHeaderComponent={header}
        data={collaboratorsState === "ready" && followingState === "ready" ? matches : []}
        keyExtractor={(person) => person.userId}
        renderItem={({ item: person }) => {
          const name = collaboratorName(person);
          const isAdded = collaboratorIds.has(person.userId);
          return (
            <Card>
              <View style={styles.personRow}>
                <Avatar name={name} uri={person.avatarUrl} size={40} />
                <AppText variant="bodyBold" style={{ flex: 1 }} numberOfLines={1}>
                  {name}
                </AppText>
                {isAdded ? (
                  <AppText variant="bodySmall" tone="secondary">
                    Added
                  </AppText>
                ) : (
                  <Button
                    label="Add"
                    accessibilityLabel={`Add ${name} as ${role}`}
                    variant="secondary"
                    size="sm"
                    fullWidth={false}
                    loading={addingUserId === person.userId}
                    disabled={addingUserId !== null}
                    onPress={() => void handleAdd(person)}
                  />
                )}
              </View>
            </Card>
          );
        }}
      />
      <Dialog
        visible={removing !== null}
        title={removing ? `Remove ${collaboratorName(removing)}?` : ""}
        message="They will no longer be a collaborator. If this list is public, they can still see it."
        buttons={[
          { text: "Cancel", style: "cancel" },
          {
            text: "Remove",
            style: "destructive",
            onPress: () => {
              const target = removing;
              if (!target) return;
              void runListMutation(() => removeCollaborator(portfolioId, target.userId), {
                success: "Collaborator removed",
                failure: "Couldn't remove the collaborator.",
              });
            },
          },
        ]}
        onClose={() => setRemoving(null)}
      />
    </>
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
  personRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  roleRow: {
    alignItems: "center",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
});
