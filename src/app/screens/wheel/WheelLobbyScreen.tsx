import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Copy, Users } from "@/components/ui/appSymbolIcons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";

import { AppSymbol, AppText, Button, Card, Chip, Screen, useChipInk } from "@/components/ui";
import { MemberAvatarRow } from "@/components/wheel/MemberAvatarRow";
import { SpinningWheel, spinningWheelHeight } from "@/components/wheel/SpinningWheel";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import {
  emptyFillLine,
  fillNeedsLocation,
  WHEEL_FILLS,
  wheelFillLine,
} from "@/features/wheel/fill";
import { leaveWheelStack } from "@/features/wheel/leaveWheel";
import { useWheelFill } from "@/features/wheel/useWheelFill";
import { useLocationStore } from "@/store/useLocationStore";
import { selectActiveWheelEntries, useWheelStore } from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type { WheelStackParamList } from "./WheelStack";
import { WheelEntryAddSheet } from "./WheelEntryAddSheet";

type Props = NativeStackScreenProps<WheelStackParamList, "WheelLobby">;

// Without parties (production) the lobby is a solo wheel: no invite code or member list.
const PARTY_ENABLED = FEATURE_FLAGS.wheelPartyEnabled;
const MAX_WHEEL_SIZE = 340;
const MIN_WHEEL_SIZE = 180;
/** Room kept under the wheel for two lines of option chips; the rest scroll. */
const MIN_OPTIONS_HEIGHT = 96;
/** The heading above the wheel keeps one height, so the wheel does not move when it changes. */
const HEADING_HEIGHT = 32;

/**
 * The Hungry Wheel: what goes on it (chips), the wheel itself, its options and Spin, on one page.
 * It turns here, and the winner opens over it.
 */
export function WheelLobbyScreen({ navigation, route }: Props) {
  const {
    colorScheme,
    componentRadii,
    componentSizes,
    palette,
    spacing,
    radii,
    semanticSpacing,
    shadows,
  } = useHungryTheme();
  const chipInk = useChipInk();
  const { width } = useWindowDimensions();
  const party = useWheelStore((s) => s.party);
  const members = useWheelStore((s) => s.members);
  const entries = useWheelStore((s) => s.entries);
  const myMemberId = useWheelStore((s) => s.myMemberId);
  const removeEntry = useWheelStore((s) => s.removeEntry);
  const triggerSpin = useWheelStore((s) => s.triggerSpin);
  const resetSpin = useWheelStore((s) => s.resetSpin);
  const grantLocation = useLocationStore((s) => s.grantLocation);

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [areaHeight, setAreaHeight] = useState(0);
  const [copied, setCopied] = useState(false);
  const [locating, setLocating] = useState(false);
  /** The name passing under the pointer while the wheel turns. */
  const [passing, setPassing] = useState<string | null>(null);

  const partyId = party?.id;
  const partyStatus = party?.status;
  const winnerEntryId = party?.winnerEntryId;
  const isHost = members.find((m) => m.id === myMemberId)?.isHost ?? false;
  const wheelFill = useWheelFill({ partyId, isHost, initialFill: route.params?.fill });
  const activeEntries = useMemo(() => selectActiveWheelEntries(entries), [entries]);

  // Everyone's wheel turns on this page and opens the winner when it stops. A guest who arrives
  // after it landed sees the winner too. Each winner opens once.
  const isFocused = useIsFocused();
  const openedWinner = useRef<string | undefined>(undefined);
  function openWinner() {
    const current = useWheelStore.getState().party;
    // Elimination mode goes on to its next round: there is no winner yet.
    if (current?.status !== "resolved" || !current.winnerEntryId) return;
    if (openedWinner.current === current.winnerEntryId) return;
    openedWinner.current = current.winnerEntryId;
    setAddSheetOpen(false);
    navigation.navigate("WheelResult", {
      partyId: current.id,
      winnerEntryId: current.winnerEntryId,
    });
  }
  const wasSpinning = useRef(partyStatus === "spinning");
  useEffect(() => {
    if (partyStatus === "spinning") {
      wasSpinning.current = true;
      // A guest can go straight from one winner to the next spin, which may land on it again.
      openedWinner.current = undefined;
      setAddSheetOpen(false);
      return;
    }
    if (partyStatus === "lobby") {
      wasSpinning.current = false;
      openedWinner.current = undefined;
      setPassing(null);
      return;
    }
    // Landed before this phone could watch it.
    if (partyStatus === "resolved" && !wasSpinning.current) openWinner();
  }, [partyStatus, winnerEntryId]);

  // The host closed the winner: the wheel is open for changes and another spin.
  const wasAway = useRef(false);
  useEffect(() => {
    if (!isFocused) {
      wasAway.current = true;
      return;
    }
    if (!wasAway.current) return;
    wasAway.current = false;
    if (isHost && partyStatus === "resolved") resetSpin();
  }, [isFocused, isHost, partyStatus, resetSpin]);

  if (!party) {
    // Restored or deep-linked without a live party: offer a way back instead of a blank screen.
    return (
      <Screen title="Hungry Wheel" subtitle="This wheel has ended" scroll={false}>
        <Button label="Start a new wheel" onPress={() => navigation.popTo("WheelHome")} />
      </Screen>
    );
  }

  const spinning = partyStatus === "spinning";
  const landed = partyStatus === "resolved";
  const canSpin = isHost && !spinning && activeEntries.length >= 2;
  const { autoVenueIds, fill, filling, foundNone, hasLocation, opensAtByVenue } = wheelFill;
  const maxWheelSize = Math.min(MAX_WHEEL_SIZE, width - 2 * semanticSpacing.screenEdge - 16);
  const wheelSize = PARTY_ENABLED
    ? activeEntries.length === 0 && !filling
      ? Math.min(136, maxWheelSize)
      : Math.min(220, maxWheelSize)
    : Math.max(
        MIN_WHEEL_SIZE,
        Math.min(
          maxWheelSize,
          (areaHeight || 480) -
            (spinningWheelHeight(0) + HEADING_HEIGHT + MIN_OPTIONS_HEIGHT + 3 * spacing[3]),
        ),
      );
  const winnerLabel = entries.find((entry) => entry.id === winnerEntryId)?.label;
  const heading = filling
    ? "Finding open stalls…"
    : landed && winnerLabel
      ? winnerLabel
      : spinning
        ? (passing ?? "Here we go…")
        : activeEntries.length === 0
          ? "The wheel is empty"
          : wheelFillLine({
              fill,
              total: activeEntries.length,
              soon: activeEntries.filter((entry) => opensAtByVenue[entry.venueId]).length,
              handAdded: activeEntries.filter((entry) => !autoVenueIds.has(entry.venueId)).length,
            });

  async function copyCode() {
    await Clipboard.setStringAsync(party!.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function turnOnLocation() {
    setLocating(true);
    try {
      await grantLocation();
    } finally {
      setLocating(false);
    }
  }

  function handleLeave() {
    // WheelStack clears the party when it closes; popToTop would only land back here.
    leaveWheelStack(navigation);
  }

  // Under the winner the chips and options step aside, so the wheel stays in view above it.
  const fillChips = landed ? null : (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -semanticSpacing.screenEdge }}
      contentContainerStyle={{ gap: spacing[2], paddingHorizontal: semanticSpacing.screenEdge }}
    >
      {WHEEL_FILLS.filter(({ id }) => hasLocation || !fillNeedsLocation(id)).map(
        ({ id, label }) => (
          <Chip
            key={id}
            label={label}
            accessibilityLabel={`Fill the wheel: ${label}`}
            accessibilityRole="radio"
            selected={fill === id}
            disabled={spinning || filling}
            onPress={() => wheelFill.choose(id)}
          />
        ),
      )}
      {hasLocation ? null : (
        <Chip
          label="Turn on location"
          tone="action"
          accessibilityHint="Fills the wheel with open stalls near you"
          disabled={locating}
          leftIcon={<AppSymbol name="nearMe" size={14} color={chipInk(false, "action")} />}
          onPress={() => void turnOnLocation()}
        />
      )}
    </ScrollView>
  );

  const optionChips = (
    <View
      style={{
        columnGap: spacing[2],
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: "center",
      }}
    >
      {activeEntries.map((entry) => {
        const opensAt = opensAtByVenue[entry.venueId];
        const label = opensAt ? `${entry.label} · ${opensAt}` : entry.label;
        const canRemove = !spinning && (isHost || entry.addedByMemberId === myMemberId);
        return (
          <Chip
            key={entry.id}
            label={label}
            accessibilityLabel={canRemove ? `Remove ${entry.label} from the wheel` : label}
            rightIcon={
              canRemove ? <AppSymbol name="close" color={palette.textMuted} size={14} /> : undefined
            }
            onPress={canRemove ? () => removeEntry(entry.id) : undefined}
            // One height with and without its cross, so the rows hold still when the wheel spins.
            style={{
              justifyContent: "center",
              maxWidth: "100%",
              minHeight: componentSizes.touchTarget,
            }}
          />
        );
      })}
      <Chip
        label="Add"
        accessibilityLabel="Add stalls to the wheel"
        tone="action"
        disabled={spinning}
        leftIcon={<AppSymbol name="add" size={14} color={chipInk(false, "action")} />}
        onPress={() => setAddSheetOpen(true)}
      />
    </View>
  );

  return (
    <>
      <Screen
        title="Hungry Wheel"
        subtitle={PARTY_ENABLED ? "Invite friends and decide together" : undefined}
        headerGap={spacing[2]}
        scroll={PARTY_ENABLED}
        footer={
          landed ? undefined : (
            <View style={{ gap: spacing[3] }}>
              {isHost ? (
                <Button
                  label={spinning ? "Spinning…" : "Spin"}
                  onPress={triggerSpin}
                  disabled={!canSpin}
                />
              ) : (
                <AppText variant="bodySmall" tone="secondary" style={{ textAlign: "center" }}>
                  {spinning ? "The wheel is turning…" : "Waiting for the host to start the spin…"}
                </AppText>
              )}
              {PARTY_ENABLED ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={handleLeave}
                  style={{ padding: spacing[2], minHeight: 44, justifyContent: "center" }}
                >
                  <AppText
                    variant="bodySmallBold"
                    tone="muted"
                    style={{ textAlign: "center", letterSpacing: 1 }}
                  >
                    Leave party
                  </AppText>
                </Pressable>
              ) : null}
            </View>
          )
        }
      >
        {PARTY_ENABLED ? (
          <>
            {/* Animated Ticket-style Code Card */}
            <View style={{ marginBottom: spacing[3] }}>
              <LinearGradient
                colors={[palette.orangeControl, palette.orangeDark]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{
                  borderRadius: componentRadii.card,
                  padding: spacing[4],
                  flexDirection: "row",
                  alignItems: "center",
                  ...shadows.floating,
                }}
              >
                {colorScheme === "dark" ? (
                  <View
                    pointerEvents="none"
                    style={{
                      backgroundColor: palette.mediaScrimSubtle,
                      borderRadius: componentRadii.card,
                      bottom: 0,
                      left: 0,
                      position: "absolute",
                      right: 0,
                      top: 0,
                    }}
                  />
                ) : null}
                <View style={{ flex: 1 }}>
                  <AppText
                    variant="micro"
                    style={{
                      color: palette.white,
                      fontWeight: "800",
                    }}
                  >
                    Active party code
                  </AppText>
                  <AppText
                    variant="display"
                    style={{
                      color: palette.white,
                      letterSpacing: 6,
                      marginTop: spacing[0.5],
                    }}
                  >
                    {party.code}
                  </AppText>
                </View>
                <Pressable
                  onPress={copyCode}
                  accessibilityRole="button"
                  accessibilityLabel={copied ? "Party code copied" : "Copy party code"}
                  style={({ pressed }) => ({
                    backgroundColor: palette.inverseSurfaceSubtle,
                    paddingHorizontal: spacing[4],
                    paddingVertical: spacing[3],
                    borderRadius: componentRadii.button,
                    alignItems: "center",
                    justifyContent: "center",
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <AppSymbol name="doc.on.doc" fallback={Copy} size={20} color={palette.white} />
                  <AppText
                    variant="micro"
                    style={{
                      color: palette.white,
                      fontWeight: "700",
                      marginTop: spacing[1],
                    }}
                  >
                    {copied ? "Copied" : "Copy"}
                  </AppText>
                </Pressable>
              </LinearGradient>
            </View>

            {/* Member section with better icons */}
            <View style={{ marginBottom: spacing[3] }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing[2],
                  marginBottom: spacing[3],
                }}
              >
                <AppSymbol name="person.2.fill" fallback={Users} size={18} color={palette.orange} />
                <AppText variant="h3">
                  People in room ({members.filter((m) => m.isPresent).length})
                </AppText>
              </View>
              <Card
                style={{
                  backgroundColor: palette.bgSoft,
                  borderColor: "transparent",
                }}
              >
                <MemberAvatarRow members={members} maxVisible={4} />
              </Card>
            </View>
          </>
        ) : null}

        {fillChips}

        <View
          style={PARTY_ENABLED ? { gap: spacing[3] } : { flex: 1, gap: spacing[3] }}
          onLayout={(event) => {
            // Spin leaves the page once the wheel lands: the wheel keeps its size.
            if (!landed) setAreaHeight(event.nativeEvent.layout.height);
          }}
        >
          <View style={{ height: HEADING_HEIGHT, justifyContent: "center" }}>
            {landed ? null : (
              <AppText
                variant={spinning ? "h2" : "h3"}
                numberOfLines={1}
                adjustsFontSizeToFit
                // The passing names are not read out; the landing is announced once.
                accessibilityLiveRegion={spinning ? "none" : "polite"}
                style={{ textAlign: "center" }}
              >
                {heading}
              </AppText>
            )}
          </View>
          {filling && activeEntries.length === 0 ? (
            <View
              style={{
                alignItems: "center",
                height: spinningWheelHeight(wheelSize),
                justifyContent: "center",
              }}
            >
              <ActivityIndicator accessibilityLabel="Finding open stalls" color={palette.orange} />
            </View>
          ) : (
            <SpinningWheel size={wheelSize} onPointerChange={setPassing} onLanded={openWinner} />
          )}
          {landed ? null : activeEntries.length === 0 && !filling ? (
            <View style={{ alignItems: "center", gap: spacing[2] }}>
              <AppText tone="secondary" style={{ textAlign: "center" }}>
                {foundNone && fill ? emptyFillLine(fill) : "Add some stalls, then spin to decide."}
              </AppText>
              {optionChips}
            </View>
          ) : PARTY_ENABLED ? (
            optionChips
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: spacing[2] }}
              showsVerticalScrollIndicator={false}
              alwaysBounceVertical={false}
            >
              {optionChips}
            </ScrollView>
          )}
        </View>
      </Screen>

      <WheelEntryAddSheet visible={addSheetOpen} onClose={() => setAddSheetOpen(false)} />
    </>
  );
}
