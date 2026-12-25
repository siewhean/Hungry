import { useEffect, useRef, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  FadeIn,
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
      entering={reduceMotion ? undefined : FadeIn.duration(180)}
      style={[{ height, position: "absolute", width }, layerStyle]}
      pointerEvents={index === 0 ? "auto" : "none"}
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
  const { palette, radii } = useHungryTheme();
  return (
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
  );
}

/**
 * The Decide for me card stack: the top card follows the finger (tilting up to 12 degrees, with a
 * "Not today" or "I'd eat this" cue), the two cards behind peek out and straighten toward the
 * front as it is dragged. Letting go past 30% of the width, or with a flick, sends it off;
 * otherwise it springs back. Under Reduce Motion nothing tilts or springs: a committed card is
 * replaced at once and the next one fades in. The X, Undo and heart buttons below, and the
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
  const { palette, spacing } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const dragX = useSharedValue(0);
  const dragOwner = useSharedValue("");
  const exitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const exiting = useRef(false);
  const top = cards[0];
  const topKey = top?.dish.id ?? "";
  const threshold = cardWidth * DECIDE_COMMIT_SHARE;

  useEffect(
    () => () => {
      if (exitTimer.current) clearTimeout(exitTimer.current);
    },
    [],
  );

  const commit = (direction: DecideSwipeDirection) => {
    if (!topKey || exiting.current) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (reduceMotion) {
      dragOwner.value = "";
      dragX.value = 0;
      onSwipe(direction);
      return;
    }
    exiting.current = true;
    dragOwner.value = topKey;
    dragX.value = withTiming((direction === "right" ? 1 : -1) * cardWidth * 1.6, {
      duration: DECIDE_EXIT_MS,
    });
    // The swipe is handed on after the card has left; the card behind is already in front.
    exitTimer.current = setTimeout(() => {
      exiting.current = false;
      onSwipe(direction);
    }, DECIDE_EXIT_MS);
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
    .onBegin(() => {
      dragOwner.value = topKey;
    })
    .onUpdate((event) => {
      dragX.value = event.translationX;
    })
    .onEnd((event) => {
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
    });

  const visible = cards.slice(0, 3);
  return (
    <View style={{ alignItems: "center", gap: spacing[5] }}>
      <View style={{ height: cardHeight + 24, width: cardWidth + 30 }} testID="decide-card-stack">
        {visible
          .map((card, index) => ({ card, index }))
          .reverse()
          .map(({ card, index }) =>
            index === 0 ? (
              <GestureDetector key={card.dish.id} gesture={pan}>
                <View
                  accessible
                  accessibilityLabel={decideCardLabel(card)}
                  accessibilityHint="Swipe right if you would eat it, left to skip. Actions are available."
                  accessibilityActions={[
                    { name: "like", label: "I'd eat this" },
                    { name: "dismiss", label: "Not today" },
                  ]}
                  onAccessibilityAction={(event) => {
                    if (event.nativeEvent.actionName === "like") onSwipe("right");
                    if (event.nativeEvent.actionName === "dismiss") onSwipe("left");
                  }}
                  style={{ height: cardHeight, position: "absolute", width: cardWidth }}
                  testID="decide-top-card"
                >
                  <DeckLayer
                    card={card}
                    index={0}
                    topKey={topKey}
                    dragX={dragX}
                    dragOwner={dragOwner}
                    width={cardWidth}
                    height={cardHeight}
                    reduceMotion={reduceMotion}
                  />
                </View>
              </GestureDetector>
            ) : (
              <View
                key={card.dish.id}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{ height: cardHeight, position: "absolute", width: cardWidth }}
              >
                <DeckLayer
                  card={card}
                  index={index}
                  topKey={topKey}
                  dragX={dragX}
                  dragOwner={dragOwner}
                  width={cardWidth}
                  height={cardHeight}
                  reduceMotion={reduceMotion}
                />
              </View>
            ),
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
