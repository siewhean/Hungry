import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { CollectionAlbumCard, NewCollectionTile } from "@/components/portfolio";
import { AppText, Chip, EmptyState, Skeleton } from "@/components/ui";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { resolveListItemCount } from "@/features/checklistPortfolio/listLabels";
import { useCreateChecklist } from "@/features/checklistPortfolio/useCreateChecklist";
import { useItemCovers, useListCovers } from "@/features/saved/useListCovers";
import { reportError } from "@/lib/monitoring/reportError";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useChecklistStore } from "@/store/useChecklistStore";
import { usePortfolioStore } from "@/store/usePortfolioStore";
import { useHungryTheme } from "@/theme";
import type { Portfolio } from "@/types/domain";

/** Whose lists show: yours, ones you follow, ones shared with you, or your lists with progress. */
export type SavedListKind = "mine" | "following" | "shared" | "progress";

const KIND_LABELS: Record<SavedListKind, string> = {
  mine: "Yours",
  following: "Following",
  shared: "Shared",
  progress: "Progress",
};

const EMPTY_HINTS: Record<SavedListKind, string> = {
  mine: 'Make lists like "Date night" or "Supper spots", then save dishes into them from any dish page.',
  following: "Follow a list and it stays here, with every dish its owner adds.",
  shared: "When a friend adds you to a list, it shows up here.",
  progress: "Make a list to work through. Each dish or stall you try is ticked off.",
};

type Props = {
  /** Your own lists, read by the page because its search covers them too. */
  ownLists: readonly Portfolio[];
  ownFailed: boolean;
  /** The first read has not come back: an empty array does not mean "no lists" yet. */
  ownLoading: boolean;
  onRetryOwn: () => void;
  canLoad: boolean;
  onOpenList: (portfolioId: string) => void;
  onCreateList: () => void;
  onFindLists: () => void;
  onOpenChecklist: (checklistId: string) => void;
  /** Asks a guest to sign in; false when they are not signed in yet. */
  requireAccount: (reason: string) => boolean;
};

/** Reads one kind of list when its chip is first chosen, and again on Retry. */
function useListKind(kind: "following" | "shared" | "progress", enabled: boolean) {
  const loadPortfolioScope = usePortfolioStore((state) => state.loadPortfolioScope);
  const loadChecklists = useChecklistStore((state) => state.loadChecklists);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      await (kind === "progress" ? loadChecklists() : loadPortfolioScope(kind));
    } catch (error) {
      reportError(error, { screen: "Favourites", action: "load_lists", tab: kind });
      setFailed(true);
    }
  }, [kind, loadChecklists, loadPortfolioScope]);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);
  return { failed, retry: () => void load() };
}

/** Display names for the owners of the lists on screen, in one read. */
function useOwnerNames(lists: readonly Portfolio[]): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  const key = [...new Set(lists.map((list) => list.ownerId))].sort().join(",");
  useEffect(() => {
    if (!key) return undefined;
    let isActive = true;
    getHungryService()
      .portfolio.getPortfolioOwnerNames(key.split(","))
      .then((found) => {
        if (isActive) setNames((current) => ({ ...current, ...found }));
      })
      .catch((error: unknown) => {
        reportError(error, { screen: "Favourites", action: "load_list_owners" });
      });
    return () => {
      isActive = false;
    };
  }, [key]);
  return names;
}

function useScopeLists(scope: "following" | "shared"): readonly Portfolio[] | undefined {
  const ids = usePortfolioStore((state) => state.scopeIds[scope]);
  const portfolios = usePortfolioStore((state) => state.portfolios);
  return useMemo(() => {
    if (!ids) return undefined;
    const byId = new Map(portfolios.map((portfolio) => [portfolio.id, portfolio]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }, [ids, portfolios]);
}

/** One grid of list tiles, two across, whatever the kind; the dashed tile comes first. */
function ListGrid({
  kind,
  tile,
  isLoading,
  failed,
  isEmpty,
  onRetry,
  tileWidth,
  children,
}: {
  kind: SavedListKind;
  tile?: React.ReactNode;
  isLoading: boolean;
  failed: boolean;
  isEmpty: boolean;
  onRetry: () => void;
  tileWidth: number;
  children: React.ReactNode;
}) {
  const { componentRadii, spacing } = useHungryTheme();
  if (failed && isEmpty) {
    return (
      <EmptyState
        kind="error"
        title={kind === "mine" ? "Couldn't load your lists" : "Couldn't load these lists"}
        body="Check your connection and try again."
        ctaLabel="Retry"
        onPress={onRetry}
      />
    );
  }
  const showSkeleton = isLoading && isEmpty;
  return (
    <View style={{ gap: spacing[4] }}>
      <View
        testID="saved-lists-grid"
        style={{
          columnGap: spacing[3],
          flexDirection: "row",
          flexWrap: "wrap",
          rowGap: spacing[4],
        }}
      >
        {tile}
        {children}
        {showSkeleton ? (
          <View accessible accessibilityLabel="Loading your lists">
            <Skeleton width={tileWidth} height={tileWidth} borderRadius={componentRadii.card} />
          </View>
        ) : null}
      </View>
      {isEmpty && !showSkeleton ? (
        <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
          {EMPTY_HINTS[kind]}
        </AppText>
      ) : null}
    </View>
  );
}

/** Lists other people made: ones you follow, or ones shared with you. */
function OthersLists({
  kind,
  canLoad,
  tileWidth,
  onOpenList,
  onFindLists,
}: Pick<Props, "canLoad" | "onOpenList" | "onFindLists"> & {
  kind: "following" | "shared";
  tileWidth: number;
}) {
  const { failed, retry } = useListKind(kind, canLoad);
  const loaded = useScopeLists(kind);
  const lists = loaded ?? [];
  const items = usePortfolioStore((state) => state.items);
  const owners = useOwnerNames(lists);
  const covers = useListCovers(lists.map((list) => list.id));
  return (
    <ListGrid
      kind={kind}
      tileWidth={tileWidth}
      isLoading={canLoad && loaded === undefined && !failed}
      failed={failed}
      isEmpty={lists.length === 0}
      onRetry={retry}
      tile={
        kind === "following" ? (
          <NewCollectionTile
            width={tileWidth}
            label="Find lists"
            hint="See what others made"
            icon="search"
            onPress={onFindLists}
          />
        ) : undefined
      }
    >
      {lists.map((list) => (
        <CollectionAlbumCard
          key={list.id}
          name={list.name}
          owner={owners[list.ownerId] ?? ""}
          itemCount={resolveListItemCount(list, items[list.id])}
          coverPhotos={covers.get(list.id) ?? []}
          width={tileWidth}
          onPress={() => onOpenList(list.id)}
        />
      ))}
    </ListGrid>
  );
}

/** Your lists with progress: how many of each you have tried, and a tile to start one. */
function ProgressLists({
  canLoad,
  tileWidth,
  onOpenChecklist,
  requireAccount,
}: Pick<Props, "canLoad" | "onOpenChecklist" | "requireAccount"> & { tileWidth: number }) {
  const { failed, retry } = useListKind("progress", canLoad);
  const checklists = useChecklistStore((state) => state.checklists);
  const isLoaded = useChecklistStore((state) => state.isLoaded);
  const items = useChecklistStore((state) => state.items);
  const loadItems = useChecklistStore((state) => state.loadItemsForChecklists);
  const { create, isCreating } = useCreateChecklist(onOpenChecklist);
  const lists = canLoad ? checklists : [];
  const ids = lists.map((list) => list.id);
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    loadItems(key.split(",")).catch((error: unknown) =>
      reportError(error, { screen: "Favourites", action: "load_checklist_items" }),
    );
  }, [key, loadItems]);
  const covers = useItemCovers(ids, items);
  return (
    <ListGrid
      kind="progress"
      tileWidth={tileWidth}
      isLoading={canLoad && !isLoaded && !failed}
      failed={failed}
      isEmpty={lists.length === 0}
      onRetry={retry}
      tile={
        <NewCollectionTile
          width={tileWidth}
          hint="Tick off what you try"
          disabled={isCreating}
          onPress={() => {
            if (requireAccount("Sign in to make a list.")) void create();
          }}
        />
      }
    >
      {lists.map((list) => {
        const loadedItems = items[list.id];
        const total = resolveListItemCount(list, loadedItems);
        return (
          <CollectionAlbumCard
            key={list.id}
            name={list.name}
            itemCount={total}
            // Without its items the count of tried ones is not known, so only the size shows.
            progress={
              loadedItems?.length
                ? {
                    tried: loadedItems.filter((item) => Boolean(item.triedAt)).length,
                    total: loadedItems.length,
                  }
                : undefined
            }
            coverPhotos={covers.get(list.id) ?? []}
            width={tileWidth}
            onPress={() => onOpenChecklist(list.id)}
          />
        );
      })}
    </ListGrid>
  );
}

/** Your own lists as albums with real cover photos, and a tile to start a new one. */
function OwnLists({
  ownLists,
  ownFailed,
  ownLoading,
  onRetryOwn,
  onOpenList,
  onCreateList,
  tileWidth,
}: Pick<
  Props,
  "ownLists" | "ownFailed" | "ownLoading" | "onRetryOwn" | "onOpenList" | "onCreateList"
> & { tileWidth: number }) {
  const items = usePortfolioStore((state) => state.items);
  const covers = useListCovers(useMemo(() => ownLists.map((list) => list.id), [ownLists]));
  return (
    <ListGrid
      kind="mine"
      tileWidth={tileWidth}
      isLoading={ownLoading}
      failed={ownFailed}
      isEmpty={ownLists.length === 0}
      onRetry={onRetryOwn}
      tile={<NewCollectionTile width={tileWidth} onPress={onCreateList} />}
    >
      {ownLists.map((list) => (
        <CollectionAlbumCard
          key={list.id}
          name={list.name}
          itemCount={resolveListItemCount(list, items[list.id])}
          coverPhotos={covers.get(list.id) ?? []}
          width={tileWidth}
          onPress={() => onOpenList(list.id)}
        />
      ))}
    </ListGrid>
  );
}

/**
 * Saved > Lists: chips choose whose lists show, and every kind is the same grid of photo tiles,
 * two across.
 */
export function SavedListsSection(props: Props) {
  const { spacing } = useHungryTheme();
  const { width } = useWindowDimensions();
  // Two columns inside the screen's spacing[4] gutters.
  const tileWidth = (Math.min(width, 440 + spacing[4] * 2) - spacing[4] * 2 - spacing[3]) / 2;
  const [kind, setKind] = useState<SavedListKind>("mine");
  const kinds: SavedListKind[] = [
    "mine",
    ...(FEATURE_FLAGS.portfoliosEnabled ? (["following", "shared"] as const) : []),
    ...(FEATURE_FLAGS.collectionsEnabled ? (["progress"] as const) : []),
  ];
  return (
    <View style={{ gap: spacing[3] }}>
      {kinds.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          accessibilityRole="tablist"
          accessibilityLabel="Whose lists"
          style={{ flexGrow: 0, marginHorizontal: -spacing[4] }}
          contentContainerStyle={{ gap: spacing[2], paddingHorizontal: spacing[4] }}
        >
          {kinds.map((key) => (
            <Chip
              key={key}
              accessibilityRole="tab"
              label={KIND_LABELS[key]}
              selected={key === kind}
              onPress={() => setKind(key)}
            />
          ))}
        </ScrollView>
      ) : null}
      {kind === "mine" ? (
        <OwnLists {...props} tileWidth={tileWidth} />
      ) : kind === "progress" ? (
        <ProgressLists {...props} tileWidth={tileWidth} />
      ) : (
        <OthersLists key={kind} {...props} kind={kind} tileWidth={tileWidth} />
      )}
    </View>
  );
}
