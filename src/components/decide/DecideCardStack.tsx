import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  withDelay,
  withSequence,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { AppSymbol, AppText } from "@/components/ui";
import type { DecideSwipeDirection } from "@/features/discovery/decideDeck";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import * as Haptics from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

import { DecideCard, decideCardLabel, type DecideCardModel } from "./DecideCard";

/** A release past this share of the card's width commits the swipe. */
export const DECIDE_COMMIT_SHARE = 0.3;
/** Or a flick this fast (points a second) after a short drag. */
const COMMIT_VELOCITY = 800;
const COMMIT_FLICK_DISTANCE = 40;
/** The card flies off over this long before the next one takes its place. */
export const DECIDE_EXIT_MS = 220;
/** The most a dragged card tilts. */
const MAX_DRAG_TILT = 12;

/** Resting poses: the top card tilts left; the two behind fan out to the right and peek out. */
export const DECK_POSES = [
  { rotate: -2, x: 0, y: 0, scale: 1, opacity: 1 },
  { rotate: 4, x: 14, y: 8, scale: 0.96, opacity: 1 },
  { rotate: 8, x: 26, y: 16, scale: 0.92, opacity: 0.6 },
] as const;
/** Under Reduce Motion the stack is straight: no tilt, a small offset only. */
const FLAT_POSES = [
  { rotate: 0, x: 0, y: 0, scale: 1, opacity: 1 },
  { rotate: 0, x: 0, y: 10, scale: 0.96, opacity: 1 },
  { rotate: 0, x: 0, y: 20, scale: 0.92, opacity: 0.6 },
] as const;

function DeckLayer({
  card,
  index,
  topKey,
  dragX,
  dragOwner,
  width,
  height,
  reduceMotion,
}: {
  card: DecideCardModel;
  index: number;
  topKey: string;
  dragX: SharedValue<number>;
  dragOwner: SharedValue<string>;
  width: number;
  height: number;
  reduceMotion: boolean;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  const threshold = width * DECIDE_COMMIT_SHARE;
  const poses = reduceMotion ? FLAT_POSES : DECK_POSES;

  // Only the card being dragged moves; the cards behind follow its progress toward the front.
  const layerStyle = useAnimatedStyle(() => {
    const x = dragOwner.value === topKey ? dragX.value : 0;
    if (index === 0) {
      const tilt = reduceMotion
        ? 0
        : Math.max(-MAX_DRAG_TILT, Math.min(MAX_DRAG_TILT, poses[0].rotate + (x / width) * 24));
      return {
        opacity: 1,
        transform: [{ translateX: x }, { rotate: `${tilt}deg` }],
      };
    }
    const progress = Math.min(1, Math.abs(x) / threshold);
    const from = poses[index];
    const to = poses[index - 1];
    const mix = (a: number, b: number) => a + (b - a) * progress;
    return {
      opacity: mix(from.opacity, to.opacity),
      transform: [
        { translateX: mix(from.x, to.x) },
        { translateY: mix(from.y, to.y) },
        { scale: mix(from.scale, to.scale) },
        { rotate: `${mix(from.rotate, to.rotate)}deg` },
      ],
    };
  });
  const likeCue = useAnimatedStyle(() => {
    const x = dragOwner.value === topKey ? dragX.value : 0;
    return { opacity: Math.max(0, Math.min(1, x / threshold)) };
  });
  const skipCue = useAnimatedStyle(() => {
    const x = dragOwner.value === topKey ? dragX.value : 0;
    return { opacity: Math.max(0, Math.min(1, -x / threshold)) };
  });

  const cue = (label: string, symbol: "saved" | "close", side: "left" | "right") => (
    <View
      style={{
        alignItems: "center",
        backgroundColor: symbol === "saved" ? palette.orangeControl : palette.navy,
        borderColor: palette.textOnDark,
        borderRadius: radii.pill,
        borderWidth: 2,
        flexDirection: "row",
        gap: spacing[1],
        paddingHorizontal: spacing[3],
        paddingVertical: spacing[2],
        position: "absolute",
        top: spacing[4],
        [side]: spacing[4],
      }}
    >
      <AppSymbol name={symbol} color={palette.textOnDark} size={18} weight="bold" />
      <AppText variant="bodySmallBold" style={{ color: palette.textOnDark }}>
        {label}
      </AppText>
    </View>
  );

  return (
    <Animated.View
      style={[{ height, position: "absolute", width }, layerStyle]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <DecideCard card={card} width={width} height={height} />
      {index === 0 ? (
        <>
          <Animated.View style={[{ ...absoluteFill }, likeCue]} pointerEvents="none">
            {cue("I'd eat this", "saved", "left")}
          </Animated.View>
          <Animated.View style={[{ ...absoluteFill }, skipCue]} pointerEvents="none">
            {cue("Not today", "close", "right")}
          </Animated.View>
        </>
      ) : null}
    </Animated.View>
  );
}

const absoluteFill = { bottom: 0, left: 0, position: "absolute", right: 0, top: 0 } as const;

/**
 * One of the round buttons under the deck. Its label is also printed under it, so the buttons
 * read as Skip, Undo and Like at a glance and the deck never needs a drag (WCAG 2.5.7). The
 * printed label is the button's own accessible name, so screen readers do not hear it twice.
 */
function RoundButton({
  label,
  hint,
  size,
  onPress,
  disabled = false,
  filled = false,
  children,
}: {
  label: string;
  hint?: string;
  size: number;
  onPress: () => void;
  disabled?: boolean;
  filled?: boolean;
  children: ReactNode;
}) {
  const { palette, radii, spacing } = useHungryTheme();
  return (
    <View style={{ alignItems: "center", gap: spacing[1] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled }}
        disabled={disabled}
        hitSlop={size < 52 ? 6 : 0}
        onPress={onPress}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: filled ? palette.orangeControl : palette.inverseSurfaceSoft,
          borderColor: filled ? palette.orangeControl : palette.inverseSurfaceStrong,
          borderRadius: radii.pill,
          borderWidth: 1,
          height: size,
          justifyContent: "center",
          opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
          transform: [{ scale: pressed ? 0.96 : 1 }],
          width: size,
        })}
      >
        {children}
      </Pressable>
      <AppText
        variant="micro"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ color: palette.inverseTextMuted, opacity: disabled ? 0.4 : 1 }}
      >
        {label}
      </AppText>
    </View>
  );
}

/**
 * The Decide for me card stack: the top card follows the finger (tilting up to 12 degrees, with a
 * "Not today" or "I'd eat this" cue), the two cards behind peek out and straighten toward the
 * front as it is dragged. Letting go past 30% of the width, or with a flick, sends it off;
 * otherwise it springs back. Under Reduce Motion nothing tilts or springs: a committed card is
 * replaced at once. The X, Undo and heart buttons below, and the
 * card's screen-reader actions, do the same as the swipes.
 */
export function DecideCardStack({
  cards,
  cardWidth,
  cardHeight,
  canUndo,
  hint,
  onSwipe,
  onUndo,
}: {
  /** The top card first; at most three are drawn. */
  cards: DecideCardModel[];
  cardWidth: number;
  cardHeight: number;
  canUndo: boolean;
  hint: string;
  onSwipe: (direction: DecideSwipeDirection) => void;
  onUndo: () => void;
}) {
  const { palette, spacing, radii } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const dragX = useSharedValue(0);
  const dragOwner = useSharedValue("");
  const panOwner = useSharedValue("");
  const guidance = useSharedValue(0);
  const locked = useSharedValue(false);
  const exiting = useRef(false);
  const top = cards[0];
  const topKey = top?.dish.id ?? "";
  const threshold = cardWidth * DECIDE_COMMIT_SHARE;
  const activeKey = useRef(topKey);

  useEffect(() => {
    activeKey.current = topKey;
    exiting.current = false;
    locked.value = false;
    guidance.value = 0;
    return () => {
      activeKey.current = "";
    };
  }, [topKey, guidance, locked]);

  const finish = (direction: DecideSwipeDirection) => {
    if (activeKey.current === topKey && exiting.current) onSwipe(direction);
  };

  const commit = (direction: DecideSwipeDirection) => {
    if (!topKey || topKey !== activeKey.current || exiting.current) return;
    guidance.value = 0;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (reduceMotion) {
      dragOwner.value = "";
      dragX.value = 0;
      onSwipe(direction);
      return;
    }
    exiting.current = true;
    locked.value = true;
    dragOwner.value = topKey;
    // Advance only when the UI thread has actually finished the exit.
    dragX.value = withTiming(
      (direction === "right" ? 1 : -1) * cardWidth * 1.6,
      {
        duration: DECIDE_EXIT_MS,
      },
      (finished) => {
        if (finished) runOnJS(finish)(direction);
      },
    );
  };

  const undo = () => {
    if (exiting.current) return;
    dragOwner.value = "";
    dragX.value = 0;
    onUndo();
  };

  const pan = Gesture.Pan()
    .enabled(Boolean(topKey))
    .activeOffsetX([-10, 10])
    .onStart(() => {
      if (locked.value) return;
      guidance.value = 0;
      dragX.value = 0;
      dragOwner.value = topKey;
      panOwner.value = topKey;
    })
    .onUpdate((event) => {
      if (!locked.value && panOwner.value === topKey) dragX.value = event.translationX;
    })
    .onEnd((event, success) => {
      // Native callbacks can outlive the card that received onStart.
      if (!success || locked.value || panOwner.value !== topKey) return;
      panOwner.value = "";
      const far = Math.abs(event.translationX) > threshold;
      const flick =
        Math.abs(event.velocityX) > COMMIT_VELOCITY &&
        Math.abs(event.translationX) > COMMIT_FLICK_DISTANCE &&
        Math.sign(event.velocityX) === Math.sign(event.translationX);
      if (far || flick) {
        runOnJS(commit)(event.translationX > 0 ? "right" : "left");
        return;
      }
      dragX.value = reduceMotion ? 0 : withSpring(0, { damping: 18, stiffness: 220 });
    })
    .onFinalize((_event, success) => {
      if (panOwner.value !== topKey) return;
      panOwner.value = "";
      if (!success && !locked.value && dragOwner.value === topKey) dragX.value = 0;
    });

  const tap = Gesture.Tap()
    .maxDistance(10)
    .onEnd((_event, success) => {
      if (!success || locked.value) return;
      guidance.value = 0;
      guidance.value = withSequence(
        withTiming(1, { duration: reduceMotion ? 0 : 180 }),
        withDelay(1100, withTiming(0, { duration: reduceMotion ? 0 : 180 })),
      );
    });
  const leftHint = useAnimatedStyle(() => ({
    opacity: guidance.value,
    transform: [{ translateX: reduceMotion ? 0 : (1 - guidance.value) * spacing[4] }],
  }));
  const rightHint = useAnimatedStyle(() => ({
    opacity: guidance.value,
    transform: [{ translateX: reduceMotion ? 0 : (guidance.value - 1) * spacing[4] }],
  }));
  const hintStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: spacing[1],
    backgroundColor: palette.navy,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[2],
    borderRadius: radii.pill,
  };
  const visible = cards.slice(0, 3);
  return (
    <View style={{ alignItems: "center", gap: spacing[5] }}>
      <View style={{ height: cardHeight + 24, width: cardWidth + 30 }} testID="decide-card-stack">
        {/* Keep the same native view and card identity when a rear layer becomes the front. */}
        {visible
          .map((card, index) => ({ card, index }))
          .reverse()
          .map(({ card, index }) => (
            <DeckLayer
              key={card.dish.id}
              card={card}
              index={index}
              topKey={topKey}
              dragX={dragX}
              dragOwner={dragOwner}
              width={cardWidth}
              height={cardHeight}
              reduceMotion={reduceMotion}
            />
          ))}
        {top && (
          <GestureDetector gesture={Gesture.Race(pan, tap)}>
            <View
              accessible
              collapsable={false}
              accessibilityLabel={decideCardLabel(top)}
              accessibilityHint="Tap for arrows. Swipe right if you would eat it, left to skip. Actions are available."
              accessibilityActions={[
                { name: "like", label: "I'd eat this" },
                { name: "dismiss", label: "Not today" },
              ]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === "like") commit("right");
                if (event.nativeEvent.actionName === "dismiss") commit("left");
              }}
              style={{ height: cardHeight, position: "absolute", width: cardWidth }}
              testID="decide-top-card"
            >
              <View
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  padding: spacing[3],
                  marginTop: spacing[5],
                }}
              >
                <Animated.View style={[hintStyle, leftHint]}>
                  <View style={{ transform: [{ rotate: "180deg" }] }}>
                    <AppSymbol name="forward" color={palette.textOnDark} size={18} />
                  </View>
                  <AppText variant="bodySmallBold" style={{ color: palette.textOnDark }}>
                    Skip
                  </AppText>
                </Animated.View>
                <Animated.View style={[hintStyle, rightHint]}>
                  <AppText variant="bodySmallBold" style={{ color: palette.textOnDark }}>
                    Like
                  </AppText>
                  <AppSymbol name="forward" color={palette.textOnDark} size={18} />
                </Animated.View>
              </View>
            </View>
          </GestureDetector>
        )}
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[6] }}>
        <RoundButton
          label="Not today"
          hint={top ? `Skips ${top.dish.name}` : undefined}
          size={60}
          disabled={!top}
          onPress={() => commit("left")}
        >
          <AppSymbol name="close" color={palette.textOnDark} size={26} weight="bold" />
        </RoundButton>
        <RoundButton
          label="Undo"
          hint="Brings back the last card"
          size={48}
          disabled={!canUndo}
          onPress={undo}
        >
          <AppSymbol name="undo" color={palette.textOnDark} size={20} weight="semibold" />
        </RoundButton>
        <RoundButton
          label="I'd eat this"
          hint={top ? `Picks ${top.dish.name}` : undefined}
          size={60}
          filled
          disabled={!top}
          onPress={() => commit("right")}
        >
          <AppSymbol name="saved" color={palette.textOnPrimary} size={26} />
        </RoundButton>
      </View>
      <AppText variant="bodySmall" style={{ color: palette.inverseTextMuted, textAlign: "center" }}>
        {hint}
      </AppText>
    </View>
  );
}
