import * as Clipboard from "expo-clipboard";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, RefreshControl, View } from "react-native";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppText, Button, EmptyState, Input } from "@/components/ui";
import {
  canShowMorePickerResults,
  nextPickerLimit,
  PICKER_PAGE_SIZE,
  searchPickerVenues,
} from "@/features/checklistPortfolio/pickerSearch";
import { sharedSourceLabel } from "@/features/socialImport/ImportSharePrompt";
import type { SocialImportRecord } from "@/features/socialImport/types";
import { useSocialImport } from "@/features/socialImport/useSocialImport";
import { reportError } from "@/lib/monitoring/reportError";
import { confirmAction } from "@/lib/runtime/confirmAction";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { VenueMenuPage } from "@/lib/services/types";
import { useSessionStore } from "@/store/useSessionStore";
import { useHungryTheme } from "@/theme";
import type { VenueSummary } from "@/types/domain";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "ImportedLinks">;

function reportImportFailure(action: string) {
  // Source links and notes are private. Upload only operation names and generic errors.
  reportError(new Error("Imported links operation failed"), { screen: "ImportedLinks", action });
}

export function ImportedLinksScreen(props: Props) {
  const ownerId = useSessionStore((state) => state.authenticatedUserId);
  return <ImportedLinksContent key={ownerId ?? "signed-out"} {...props} />;
}

function ImportedLinksContent({ navigation, route }: Props) {
  const imports = useSocialImport();
  const [showPaste, setShowPaste] = useState(false);
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [findingId, setFindingId] = useState<string | undefined>(
    route.params?.find ? route.params.localId : undefined,
  );
  const { spacing } = useHungryTheme();
  const activeRecord = findingId ? imports.resolveRecord(findingId) : undefined;
  const highlightId = route.params?.localId;
  const highlightedRecord = highlightId ? imports.resolveRecord(highlightId) : undefined;
  const records = highlightedRecord
    ? [highlightedRecord, ...imports.records.filter((record) => record.id !== highlightedRecord.id)]
    : imports.records;

  useEffect(() => {
    setFindingId(route.params?.find ? route.params.localId : undefined);
  }, [route.params?.find, route.params?.localId]);

  const run = async (action: string, fallback: string, operation: () => Promise<void>) => {
    setError(null);
    try {
      await operation();
    } catch {
      reportImportFailure(action);
      setError(fallback);
    }
  };

  const saveLink = async () => {
    if (working || !url.trim()) return;
    setWorking(true);
    await run("save", "Couldn’t save the link. Check the link and try again.", async () => {
      const candidate = new URL(url.trim());
      if (candidate.protocol !== "https:" || candidate.username || candidate.password) {
        throw new Error("Invalid shared link");
      }
      await imports.save(url, note);
      setUrl("");
      setNote("");
      setShowPaste(false);
    });
    setWorking(false);
  };

  const remove = (record: SocialImportRecord) => {
    confirmAction({
      title: "Remove imported link?",
      message: "Saved stalls and dishes will stay in Saved.",
      confirmLabel: "Remove",
      destructive: true,
      onConfirm: () =>
        void run("remove", "Couldn’t remove this import.", () => imports.remove(record)),
    });
  };

  if (!imports.enabled) {
    return (
      <ProfileScreenShell title="Imported links">
        <EmptyState title="Imported links are unavailable" />
      </ProfileScreenShell>
    );
  }

  if (activeRecord && !activeRecord.pending) {
    return (
      <ProfileScreenShell
        title="Find a place"
        headerLeft={
          <Button
            label="Back to imports"
            variant="ghost"
            size="sm"
            fullWidth={false}
            onPress={() => setFindingId(undefined)}
          />
        }
      >
        <ImportPlacePicker
          key={activeRecord.localId}
          onConfirm={async (venueId, dishId) => {
            await imports.confirm(activeRecord, venueId, dishId);
            setFindingId(undefined);
          }}
        />
      </ProfileScreenShell>
    );
  }

  return (
    <ProfileScreenShell
      title="Imported links"
      testID="imported-links-screen"
      refreshControl={
        <RefreshControl
          refreshing={imports.loading && imports.records.length > 0}
          onRefresh={() => void run("refresh", "Couldn’t load imported links.", imports.refresh)}
        />
      }
    >
      {imports.hasUnclaimed ? (
        <Button
          label="Save shared posts to this account"
          variant="secondary"
          onPress={() => void run("claim", "Couldn’t save shared posts.", imports.claim)}
        />
      ) : null}
      {imports.intakeEnabled && !showPaste ? (
        <Button label="Paste a link" onPress={() => setShowPaste(true)} />
      ) : null}
      {imports.intakeEnabled && showPaste ? (
        <View style={{ gap: spacing[2] }}>
          <Input
            label="Link"
            autoCapitalize="none"
            autoCorrect={false}
            inputMode="url"
            maxLength={2048}
            value={url}
            onChangeText={setUrl}
          />
          <Button
            label="Paste from clipboard"
            variant="secondary"
            onPress={() =>
              void run("paste", "Couldn’t read your clipboard.", async () => {
                setUrl(await Clipboard.getStringAsync());
              })
            }
          />
          <Input label="Note (optional)" value={note} onChangeText={setNote} maxLength={1000} />
          <Button
            label="Save link"
            disabled={!url.trim()}
            loading={working}
            onPress={() => void saveLink()}
          />
          <Button
            label="Cancel"
            variant="ghost"
            disabled={working}
            onPress={() => setShowPaste(false)}
          />
        </View>
      ) : null}
      {error ? <AppText accessibilityRole="alert">{error}</AppText> : null}
      {imports.error ? (
        <View style={{ gap: spacing[2] }}>
          <AppText accessibilityRole="alert">{imports.error}</AppText>
          <Button
            label="Try again"
            variant="secondary"
            onPress={() => void run("refresh", "Couldn’t load imported links.", imports.refresh)}
          />
        </View>
      ) : imports.loading && records.length === 0 ? (
        <ActivityIndicator accessibilityLabel="Loading imported links" />
      ) : records.length === 0 ? (
        <EmptyState
          title="No imported links yet"
          body="Share a post to Hungry or paste a link here."
        />
      ) : null}
      {records.map((record) => (
        <ImportCard
          key={record.localId}
          record={record}
          onOpenOriginal={(sourceUrl) =>
            void run("open_original", "Couldn’t open the original post.", async () => {
              const url = new URL(sourceUrl);
              if (url.protocol !== "https:" || url.username || url.password)
                throw new Error("Invalid URL");
              await Linking.openURL(url.toString());
            })
          }
          onOpenStall={(venueId) => navigation.navigate("StallDetail", { venueId })}
          onOpenDish={(dishId) => navigation.navigate("DishDetail", { dishId, source: "saved" })}
          onFind={() => setFindingId(record.localId)}
          onRemove={() => remove(record)}
        />
      ))}
      {imports.hasMore ? (
        <Button
          label="Load more links"
          loading={imports.loading}
          variant="secondary"
          onPress={() => void run("load_more", "Couldn’t load more links.", imports.loadMore)}
        />
      ) : null}
    </ProfileScreenShell>
  );
}

function ImportCard({
  record,
  onOpenOriginal,
  onOpenStall,
  onOpenDish,
  onFind,
  onRemove,
}: {
  record: SocialImportRecord;
  onOpenOriginal: (url: string) => void;
  onOpenStall: (venueId: string) => void;
  onOpenDish: (dishId: string) => void;
  onFind: () => void;
  onRemove: () => void;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const { sourceUrl, note, venueId, venueName, dishId, dishName } = record;
  return (
    <View
      style={{
        backgroundColor: palette.surface,
        borderColor: palette.border,
        borderWidth: 1,
        borderRadius: radii.lg,
        gap: spacing[2],
        padding: spacing[3],
      }}
    >
      <AppText variant="bodyBold">
        {record.unsupported ? "Unsupported share" : sharedSourceLabel(sourceUrl)}
      </AppText>
      {note ? <AppText tone="secondary">{note}</AppText> : null}
      {record.pending ? (
        <AppText variant="bodySmall" tone="secondary">
          {record.unsupported
            ? "This share didn’t contain a supported public link or note. Share it again or paste a public HTTPS link."
            : "Saved on this device. You can link a place after it syncs."}
        </AppText>
      ) : null}
      {venueId && venueName ? (
        <Button label={venueName} variant="secondary" onPress={() => onOpenStall(venueId)} />
      ) : null}
      {dishId && dishName ? (
        <Button label={dishName} variant="secondary" onPress={() => onOpenDish(dishId)} />
      ) : null}
      {sourceUrl ? (
        <Button
          label="Open original"
          variant="secondary"
          onPress={() => onOpenOriginal(sourceUrl)}
        />
      ) : null}
      {!record.pending ? (
        <Button
          label={venueId ? "Change place" : "Find a place"}
          variant="secondary"
          onPress={onFind}
        />
      ) : null}
      <Button label="Remove" variant="ghost" onPress={onRemove} />
    </View>
  );
}

function ImportPlacePicker({
  onConfirm,
}: {
  onConfirm: (venueId: string, dishId?: string) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PICKER_PAGE_SIZE);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState<{
    query: string;
    venues: VenueSummary[];
    failed: boolean;
  }>();
  const [venue, setVenue] = useState<VenueSummary>();
  const queryTrimmed = query.trim();

  useEffect(() => {
    if (venue || queryTrimmed.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      void searchPickerVenues(queryTrimmed, limit).then(
        (venues) => {
          if (current) setSearch({ query: queryTrimmed, venues, failed: false });
        },
        () => {
          if (!current) return;
          reportImportFailure("search");
          setSearch({ query: queryTrimmed, venues: [], failed: true });
        },
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [attempt, limit, queryTrimmed, venue]);

  if (venue)
    return (
      <ImportDishPicker venue={venue} onBack={() => setVenue(undefined)} onConfirm={onConfirm} />
    );

  const result = search?.query === queryTrimmed ? search : undefined;
  return (
    <>
      <Input
        label="Search Hungry stalls"
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setLimit(PICKER_PAGE_SIZE);
        }}
      />
      {queryTrimmed.length < 2 ? null : !result ? (
        <ActivityIndicator accessibilityLabel="Searching stalls" />
      ) : result.failed ? (
        <EmptyState
          title="Couldn’t search stalls"
          ctaLabel="Try again"
          onPress={() => setAttempt(attempt + 1)}
        />
      ) : result.venues.length === 0 ? (
        <EmptyState title="No stalls found" />
      ) : (
        <>
          {result.venues.map((item) => {
            const location = [item.buildingName, item.unitNumber, item.address || item.postalCode]
              .filter(Boolean)
              .join(" · ");
            const label = location ? `${item.name}\n${location}` : item.name;
            return (
              <Button
                key={item.id}
                variant="secondary"
                label={label}
                onPress={() => setVenue(item)}
              />
            );
          })}
          {canShowMorePickerResults(result.venues.length, limit) ? (
            <Button
              label="Show more stalls"
              variant="secondary"
              onPress={() => setLimit(nextPickerLimit(limit))}
            />
          ) : null}
        </>
      )}
    </>
  );
}

function ImportDishPicker({
  venue,
  onBack,
  onConfirm,
}: {
  venue: VenueSummary;
  onBack: () => void;
  onConfirm: (venueId: string, dishId?: string) => Promise<void>;
}) {
  const [menu, setMenu] = useState<VenueMenuPage>();
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuFailed, setMenuFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [dishId, setDishId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const loadPage = useCallback(
    async (cursor?: VenueMenuPage["nextCursor"]): Promise<VenueMenuPage> => {
      const discovery = getHungryService().discovery;
      return discovery.listDishesByVenuePage
        ? discovery.listDishesByVenuePage(venue.id, cursor)
        : { dishes: await discovery.listDishesByVenue(venue.id) };
    },
    [venue.id],
  );

  useEffect(() => {
    let current = true;
    setMenuLoading(true);
    setMenuFailed(false);
    void loadPage().then(
      (page) => {
        if (!current) return;
        setMenu(page);
        setMenuLoading(false);
      },
      () => {
        if (!current) return;
        reportImportFailure("load_menu");
        setMenuLoading(false);
        setMenuFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [attempt, loadPage]);

  const loadMoreMenu = async () => {
    if (!menu?.nextCursor || menuLoading) return;
    setMenuLoading(true);
    setMenuFailed(false);
    try {
      const page = await loadPage(menu.nextCursor);
      const seen = new Set(menu.dishes.map((dish) => dish.id));
      setMenu({
        ...page,
        dishes: [...menu.dishes, ...page.dishes.filter((dish) => !seen.has(dish.id))],
      });
    } catch {
      reportImportFailure("load_more_menu");
      setMenuFailed(true);
    } finally {
      setMenuLoading(false);
    }
  };

  const savePlace = async () => {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    try {
      await onConfirm(venue.id, dishId);
    } catch {
      reportImportFailure("confirm");
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <AppText variant="h3">{venue.name}</AppText>
      <Button label="Choose another stall" variant="secondary" disabled={saving} onPress={onBack} />
      <AppText variant="bodyBold">Choose a dish (optional)</AppText>
      {menuLoading && !menu ? <ActivityIndicator accessibilityLabel="Loading stall menu" /> : null}
      {menuFailed ? (
        <EmptyState
          title="Couldn’t load the menu"
          ctaLabel="Retry menu"
          onPress={() => (menu?.nextCursor ? void loadMoreMenu() : setAttempt(attempt + 1))}
        />
      ) : null}
      {menu?.dishes.length === 0 && !menu.nextCursor ? <AppText>No dishes listed</AppText> : null}
      {menu?.dishes.map((dish) => (
        <Button
          key={dish.id}
          label={dish.name}
          variant={dishId === dish.id ? "primary" : "secondary"}
          accessibilityState={{ selected: dishId === dish.id }}
          disabled={saving}
          onPress={() => setDishId(dishId === dish.id ? undefined : dish.id)}
        />
      ))}
      {menu?.nextCursor ? (
        <Button
          label="Show more dishes"
          variant="secondary"
          loading={menuLoading}
          onPress={() => void loadMoreMenu()}
        />
      ) : null}
      {saveFailed ? (
        <AppText accessibilityRole="alert">
          Couldn’t link this place. Your imported link is still saved.
        </AppText>
      ) : null}
      <Button
        label={dishId ? "Save stall and dish" : "Save place"}
        loading={saving}
        onPress={() => void savePlace()}
      />
    </>
  );
}
