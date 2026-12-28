/**
 * The wheel with its fixed pointer at 12 o'clock. It turns in place whenever the party starts a
 * spin, on every phone in the party, and settles the spin when it stops.
 *
 *   winnerIndex   = getSpinWinnerIndex(seed, spinEntries.length)  // integer seed % n
 *   winnerAngle   = the middle of that slice
 *   totalRotation = 5 * 360 + (360 - winnerAngle)  // 5 full spins + correction
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import { Path, Svg } from "react-native-svg";

import { WheelSvg } from "@/components/wheel/WheelSvg";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import * as Haptics from "@/lib/haptics";
import {
  getSpinWinnerIndex,
  selectActiveWheelEntries,
  selectSpinEntries,
  useWheelStore,
} from "@/store/useWheelStore";
import { useHungryTheme } from "@/theme";
import type { WheelEntry } from "@/types/domain";

/** Minimum gap between segment-crossing haptics, so a fast spin isn't one long buzz. */
const HAPTIC_MIN_INTERVAL_MS = 90;
/** With Reduce Motion on, the wheel settles in one short turn instead of a 4s spin. */
const REDUCED_MOTION_SPIN_MS = 400;
const FULL_TURNS = 5;
const RING_WIDTH = 8;
const POINTER_WIDTH = 34;
const POINTER_HEIGHT = 30;
/** How far the pointer's tip reaches over the wheel. */
const POINTER_OVERLAP = 18;

/** The height the wheel takes at a given wheel size: the ring and the pointer above it. */
export function spinningWheelHeight(size: number): number {
  return size + 2 * RING_WIDTH + POINTER_HEIGHT - POINTER_OVERLAP;
}

interface Props {
  size: number;
  /** The name under the pointer while the wheel turns. */
  onPointerChange?: (label: string) => void;
  /** The wheel stopped and the spin is settled in the store. */
  onLanded: () => void;
}

export function SpinningWheel({ size, onPointerChange, onLanded }: Props) {
  const { motion, palette } = useHungryTheme();
  const party = useWheelStore((s) => s.party);
  const entries = useWheelStore((s) => s.entries);
  const completeSpin = useWheelStore((s) => s.completeSpin);
  const reduceMotion = useReduceMotion();

  const spinAnim = useRef(new Animated.Value(0)).current;
  const isSpinning = useRef(false);
  const lastSegment = useRef(0);
  const lastTickAt = useRef(0);
  const callbacks = useRef({ onLanded, onPointerChange });
  callbacks.current = { onLanded, onPointerChange };

  // The list one spin started with. Its winner is picked from this list, so the wheel keeps drawing
  // it until the next spin or the lobby, whatever anyone adds or removes meanwhile.
  const [spunEntries, setSpunEntries] = useState<WheelEntry[] | null>(null);
  const liveEntries = useMemo(() => selectActiveWheelEntries(entries), [entries]);
  const activeEntries =
    spunEntries && party && party.status !== "lobby" ? spunEntries : liveEntries;

  useEffect(() => {
    const segmentAngle = 360 / Math.max(1, activeEntries.length);
    const listenerId = spinAnim.addListener(({ value }) => {
      if (reduceMotion || !isSpinning.current) return;
      const segment = Math.floor(value / segmentAngle);
      if (segment === lastSegment.current) return;
      lastSegment.current = segment;
      const now = Date.now();
      if (now - lastTickAt.current < HAPTIC_MIN_INTERVAL_MS) return;
      lastTickAt.current = now;
      // A segment passing the pointer is a value change: the system selection tick, nothing else.
      void Haptics.selectionAsync();
      const underPointer = Math.floor(((360 - (value % 360)) % 360) / segmentAngle);
      const label = activeEntries[underPointer]?.label;
      if (label) callbacks.current.onPointerChange?.(label);
    });
    return () => spinAnim.removeListener(listenerId);
  }, [activeEntries, reduceMotion, spinAnim]);

  // Watch for the start of a spin: party.spinSeed is set when it fires.
  useEffect(() => {
    if (party?.status !== "spinning" || party.spinSeed == null || !party.spinStartedAt) return;
    if (isSpinning.current) return;
    const wheel = useWheelStore.getState();
    const spinEntries = selectSpinEntries(wheel.entries, wheel.spinEntryIds);
    if (spinEntries.length < 2) return;
    setSpunEntries(spinEntries);

    const segmentAngle = 360 / spinEntries.length;
    const winnerIndex = getSpinWinnerIndex(party.spinSeed, spinEntries.length);
    const winnerAngle = winnerIndex * segmentAngle + segmentAngle / 2;
    const totalRotation = (reduceMotion ? 0 : FULL_TURNS) * 360 + (360 - winnerAngle);
    // Sync delay: all clients start at the same moment
    const delay = Math.max(0, party.spinStartedAt - Date.now());

    const timer = setTimeout(() => {
      isSpinning.current = true;
      spinAnim.setValue(0);
      lastSegment.current = 0;
      Animated.timing(spinAnim, {
        toValue: totalRotation,
        duration: reduceMotion ? REDUCED_MOTION_SPIN_MS : motion.wheelSpin,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        isSpinning.current = false;
        const winnerEntry = spinEntries[winnerIndex];
        if (!finished || !winnerEntry) return;
        AccessibilityInfo.announceForAccessibility(`The wheel landed on ${winnerEntry.label}`);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        // Settle the spin locally: solo has no server to broadcast party_resolved.
        completeSpin(winnerEntry.id);
        callbacks.current.onLanded();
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

  // Left mid-spin: a wheel nobody sees must not land and open its winner later.
  useEffect(() => () => spinAnim.stopAnimation(), [spinAnim]);

  const rotation = spinAnim.interpolate({
    inputRange: [0, 360],
    outputRange: ["0deg", "360deg"],
  });

  return (
    <View style={{ alignItems: "center" }}>
      <View style={{ marginBottom: -POINTER_OVERLAP, zIndex: 1 }} pointerEvents="none">
        <Svg width={POINTER_WIDTH} height={POINTER_HEIGHT} viewBox="0 0 34 30">
          <Path
            d="M4 3h26L17 27z"
            fill={palette.text}
            stroke={palette.bg}
            strokeWidth={3}
            strokeLinejoin="round"
          />
        </Svg>
      </View>
      <View
        style={{
          backgroundColor: palette.pillFill,
          borderRadius: size / 2 + RING_WIDTH,
          padding: RING_WIDTH,
        }}
      >
        <Animated.View style={{ transform: [{ rotate: rotation }] }}>
          <WheelSvg
            entries={activeEntries}
            size={size}
            winnerId={party?.status === "resolved" ? party.winnerEntryId : undefined}
          />
        </Animated.View>
      </View>
    </View>
  );
}
