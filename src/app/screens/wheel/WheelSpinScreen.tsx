/**
 * WheelSpinScreen
 *
 * Full-screen wheel with:
 *  - Member avatar row (present members only)
 *  - Static pointer triangle at 12 o'clock
 *  - Animated.View wrapping WheelSvg — rotated via deterministic seed
 *  - Host: "Spin" button; Members: "Waiting for host…" label
 *
 * Spin math (matches plan §3):
 *   winnerIndex   = getSpinWinnerIndex(seed, activeEntries.length)  // integer seed % n
 *   segmentAngle  = 360 / activeEntries.length
 *   winnerAngle   = winnerIndex * segmentAngle + segmentAngle / 2
 *   totalRotation = 5 * 360 + (360 - winnerAngle)  // 5 full spins + correction
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  View,
  StyleSheet,
  useWindowDimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Play, X } from "@/components/ui/appSymbolIcons";
import * as Haptics from "@/lib/haptics";
import { LinearGradient } from "expo-linear-gradient";

import { AppSymbol, AppText, Badge, Button, Card } from "@/components/ui";
import { MemberAvatarRow } from "@/components/wheel/MemberAvatarRow";
import { WheelSvg } from "@/components/wheel/WheelSvg";
import { FEATURE_FLAGS } from "@/constants/featureFlags";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import {
  getSpinWinnerIndex,
  selectActiveWheelEntries,
  selectSpinEntries,
  useWheelStore,
} from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type { WheelEntry } from "@/types/domain";
import type { WheelStackParamList } from "./WheelStack";

type Props = NativeStackScreenProps<WheelStackParamList, "WheelSpin">;

// Without parties (production) the wheel is solo and always classic.
const PARTY_ENABLED = FEATURE_FLAGS.wheelPartyEnabled;

const MAX_WHEEL_SIZE = 300;
const POINTER_SIZE = 44;
/** Minimum gap between segment-crossing haptics, so a fast spin isn't one long buzz. */
const HAPTIC_MIN_INTERVAL_MS = 90;
/** With Reduce Motion on, the wheel settles in one short turn instead of a 4s spin. */
const REDUCED_MOTION_SPIN_MS = 400;

export function WheelSpinScreen({ navigation }: Props) {
  const { motion, palette, radii, spacing, zIndex, shadows } = useHungryTheme();
  const { width, height } = useWindowDimensions();
  const [wheelArea, setWheelArea] = useState<{ width: number; height: number }>();
  const ringInset = spacing[2] + 2;
  const pointerOverhang = POINTER_SIZE - spacing[4];
  const wheelSize = Math.floor(
    Math.min(
      MAX_WHEEL_SIZE,
      (wheelArea?.width ?? width) - 2 * (spacing[3] + ringInset),
      (wheelArea?.height ?? height * 0.5) - pointerOverhang - 2 * ringInset,
    ),
  );

  const party = useWheelStore((s) => s.party);
  const members = useWheelStore((s) => s.members);
  const entries = useWheelStore((s) => s.entries);
  const myMemberId = useWheelStore((s) => s.myMemberId);
  const triggerSpin = useWheelStore((s) => s.triggerSpin);
  const completeSpin = useWheelStore((s) => s.completeSpin);
  const resetSpin = useWheelStore((s) => s.resetSpin);

  const spinAnim = useRef(new Animated.Value(0)).current;
  const isSpinning = useRef(false);
  const lastHapticAngle = useRef(0);
  const lastHapticAt = useRef(0);
  const reduceMotion = useReduceMotion();

  // The list one spin started with. Its winner is picked from this list, so the wheel keeps drawing
  // it until the next spin or the lobby, whatever anyone adds or removes meanwhile.
  const [spunEntries, setSpunEntries] = useState<WheelEntry[] | null>(null);
  const liveEntries = useMemo(() => selectActiveWheelEntries(entries), [entries]);
  const activeEntries =
    spunEntries && party && party.status !== "lobby" ? spunEntries : liveEntries;
  const navigationRef = useRef(navigation);
  navigationRef.current = navigation;
  const isHost = members.find((m) => m.id === myMemberId)?.isHost ?? false;

  // Track animation for haptics
  useEffect(() => {
    const segmentAngle = 360 / Math.max(1, activeEntries.length);

    // We expect totalRotation to be around 5 * 360 = 1800+ degrees.
    // The animation is Easing.out(Easing.cubic), so speed is high at first.

    const listenerId = spinAnim.addListener(({ value }) => {
      if (reduceMotion) return;
      const currentSegment = Math.floor(value / segmentAngle);
      const lastSegment = Math.floor(lastHapticAngle.current / segmentAngle);

      if (currentSegment !== lastSegment) {
        lastHapticAngle.current = value;
        const now = Date.now();
        if (now - lastHapticAt.current < HAPTIC_MIN_INTERVAL_MS) return;
        lastHapticAt.current = now;

        // A segment passing the pointer is a value change: the system selection tick, nothing else.
        void Haptics.selectionAsync();
      }
    });

    return () => {
      spinAnim.removeListener(listenerId);
    };
  }, [activeEntries.length, reduceMotion, spinAnim]);

  // Watch for spin_triggered event — party.spinSeed is set when it fires.
  useEffect(() => {
    if (party?.status !== "spinning" || party.spinSeed == null || !party.spinStartedAt) return;
    if (isSpinning.current) return;
    const wheel = useWheelStore.getState();
    const spinEntries = selectSpinEntries(wheel.entries, wheel.spinEntryIds);
    if (spinEntries.length < 2) return;
    setSpunEntries(spinEntries);

    const seed = party.spinSeed;
    const startedAt = party.spinStartedAt;
    const partyId = party.id;

    const segmentAngle = 360 / spinEntries.length;
    const winnerIndex = getSpinWinnerIndex(seed, spinEntries.length);
    const winnerAngle = winnerIndex * segmentAngle + segmentAngle / 2;
    const fullTurns = reduceMotion ? 0 : 5;
    const totalRotation = fullTurns * 360 + (360 - winnerAngle);

    // Sync delay: all clients start at the same moment
    const delay = Math.max(0, startedAt - Date.now());

    const timer = setTimeout(() => {
      isSpinning.current = true;
      spinAnim.setValue(0);
      lastHapticAngle.current = 0;

      Animated.timing(spinAnim, {
        toValue: totalRotation,
        duration: reduceMotion ? REDUCED_MOTION_SPIN_MS : motion.wheelSpin,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        isSpinning.current = false;

        const winnerEntry = spinEntries[winnerIndex];
        if (!winnerEntry) return;
        AccessibilityInfo.announceForAccessibility(`The wheel landed on ${winnerEntry.label}`);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

        // Settle the spin locally (solo has no server to broadcast party_resolved),
        // then route on the resolved state.
        completeSpin(winnerEntry.id);
        const currentParty = useWheelStore.getState().party;
        if (currentParty?.status === "resolved" && currentParty.winnerEntryId) {
          // Pushed, not replaced, so closing the pop-up lands back on this spin screen.
          navigationRef.current.navigate("WheelResult", {
            partyId: currentParty.id,
            winnerEntryId: currentParty.winnerEntryId,
          });
        } else {
          // Elimination mode: go back to lobby for next round.
          navigationRef.current.replace("WheelLobby", {
            partyId: currentParty?.id ?? partyId,
          });
        }
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [
    completeSpin,
    motion.wheelSpin,
    party?.id,
    party?.spinSeed,
    party?.spinStartedAt,
    party?.status,
    reduceMotion,
    spinAnim,
  ]);

  // Swiped away mid-spin: a wheel nobody sees must not land and open its winner later.
  useEffect(() => () => spinAnim.stopAnimation(), [spinAnim]);

  const rotation = spinAnim.interpolate({
    inputRange: [0, 360],
    outputRange: ["0deg", "360deg"],
  });

  if (!party) {
    // Restored or deep-linked without a live party: offer a way back instead of a blank screen.
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.bg,
          padding: spacing[5],
          gap: spacing[4],
        }}
      >
        <AppText variant="h2">This wheel has ended</AppText>
        <Button label="Start a new wheel" onPress={() => navigation.popTo("WheelHome")} />
      </View>
    );
  }

  const spinning = party.status === "spinning";
  const canSpin = isHost && !spinning && activeEntries.length >= 2;

  function handleClose() {
    spinAnim.stopAnimation();
    isSpinning.current = false;
    resetSpin();
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.replace("WheelLobby", { partyId: party!.id });
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <LinearGradient colors={[palette.bg, palette.bgSoft]} style={StyleSheet.absoluteFill} />

      {/* Decorative background pattern (subtle circles) */}
      <View
        style={{
          bottom: 0,
          left: 0,
          position: "absolute",
          right: 0,
          top: 0,
          opacity: 0.03,
          overflow: "hidden",
        }}
        pointerEvents="none"
      >
        <View
          style={{
            position: "absolute",
            top: -100,
            right: -100,
            width: 400,
            height: 400,
            borderRadius: 200,
            borderWidth: 40,
            borderColor: palette.orange,
          }}
        />
        <View
          style={{
            position: "absolute",
            bottom: -50,
            left: -50,
            width: 200,
            height: 200,
            borderRadius: 100,
            borderWidth: 20,
            borderColor: palette.orange,
          }}
        />
      </View>

      {/* Member row */}
      <View
        style={{
          paddingTop: spacing[2],
          paddingHorizontal: spacing[3],
          paddingBottom: spacing[4],
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close wheel"
          hitSlop={8}
          onPress={handleClose}
          style={({ pressed }) => ({
            alignSelf: "flex-start",
            alignItems: "center",
            justifyContent: "center",
            width: 44,
            height: 44,
            borderRadius: radii.pill,
            backgroundColor: palette.bgSoft,
            marginBottom: spacing[2],
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <AppSymbol name="xmark" fallback={X} size={20} color={palette.text} />
        </Pressable>
        {PARTY_ENABLED ? <MemberAvatarRow members={members} maxVisible={5} /> : null}
      </View>

      {/* Wheel area */}
      <View
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
        onLayout={(event) => {
          const { width: areaWidth, height: areaHeight } = event.nativeEvent.layout;
          setWheelArea({ width: areaWidth, height: areaHeight });
        }}
      >
        {wheelSize > spacing[8] ? (
          <>
            {/* Pointer - Improved with Gradient/Shadow */}
            <View
              style={{
                alignItems: "center",
                zIndex: zIndex.overlay,
                marginBottom: -spacing[4],
              }}
            >
              <LinearGradient
                colors={[palette.orange, palette.orangeDark]}
                style={{
                  width: POINTER_SIZE,
                  height: POINTER_SIZE,
                  borderRadius: radii.pill,
                  alignItems: "center",
                  justifyContent: "center",
                  ...shadows.floating,
                  borderWidth: 3,
                  borderColor: palette.white,
                }}
              >
                <View
                  style={{
                    width: 0,
                    height: 0,
                    borderLeftWidth: 10,
                    borderRightWidth: 10,
                    borderTopWidth: 12,
                    borderLeftColor: "transparent",
                    borderRightColor: "transparent",
                    borderTopColor: palette.white,
                    marginTop: 2,
                  }}
                />
              </LinearGradient>
            </View>

            {/* Spinning wheel with outer ring */}
            <View
              style={{
                padding: spacing[2],
                borderRadius: wheelSize / 2 + ringInset,
                backgroundColor: palette.bgSoft,
                borderWidth: 2,
                borderColor: palette.border,
                ...shadows.card,
              }}
            >
              <Animated.View style={{ transform: [{ rotate: rotation }] }}>
                <WheelSvg entries={activeEntries} size={wheelSize} />
              </Animated.View>
            </View>
          </>
        ) : null}
      </View>

      {/* Mode badge + entry count */}
      <View
        style={{
          flexDirection: "row",
          justifyContent: "center",
          alignItems: "center",
          gap: spacing[2],
          paddingHorizontal: spacing[3],
          paddingBottom: spacing[2],
        }}
      >
        {PARTY_ENABLED || party.spinMode !== "classic" ? (
          <Badge
            label={
              party.spinMode === "classic" ? "Classic" : `Elimination — Round ${party.currentRound}`
            }
            tone="orange"
          />
        ) : null}
        <AppText variant="micro" tone="secondary">
          {activeEntries.length} options active
        </AppText>
      </View>

      {/* Controls */}
      <View
        style={{
          paddingHorizontal: spacing[3],
          paddingBottom: spacing[2],
          alignItems: "center",
        }}
      >
        {isHost ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spinning ? "Spinning" : "Spin the wheel"}
            accessibilityState={{ disabled: !canSpin, busy: spinning }}
            onPress={triggerSpin}
            disabled={!canSpin}
            style={({ pressed }) => [
              {
                flexDirection: "row",
                alignItems: "center",
                gap: spacing[3],
                backgroundColor: canSpin ? palette.orangeControl : palette.bgSoft,
                paddingHorizontal: spacing[8],
                paddingVertical: spacing[4],
                borderRadius: radii.pill,
                opacity: canSpin ? (pressed ? 0.9 : 1) : 0.5,
                ...shadows.floating,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
          >
            <AppSymbol
              name="play.fill"
              fallback={Play}
              filled={canSpin}
              size={24}
              color={canSpin ? palette.textOnPrimary : palette.textMuted}
            />
            <AppText
              variant="h2"
              style={{
                color: canSpin ? palette.textOnPrimary : palette.textMuted,
                fontWeight: "800",
              }}
            >
              {spinning ? "Spinning…" : "Spin"}
            </AppText>
          </Pressable>
        ) : (
          <Card
            style={{
              backgroundColor: palette.bgSoft,
              borderColor: "transparent",
              paddingVertical: spacing[4],
            }}
          >
            <AppText tone="secondary" style={{ textAlign: "center", fontWeight: "600" }}>
              {spinning ? "The wheel is turning…" : "Waiting for the host to spin"}
            </AppText>
          </Card>
        )}
      </View>
    </SafeAreaView>
  );
}
