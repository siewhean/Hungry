import React, { useCallback, useEffect, useMemo } from "react";
import {
  Image,
  ImageSourcePropType,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { tapHaptic } from "@/lib/haptics";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import {
  BASE_MUNCHY_PREVIEW,
  BASE_MUNCHY_RIV,
  NOODLE_COSTUME_BY_SLUG,
} from "@/features/paywall/munchyCostumes";
import type { NoodleCostumeSlug } from "@/features/paywall/munchyCostumeMeta";
import { useMascotStore } from "@/store/useMascotStore";
import {
  Fit,
  RiveView,
  useRiveBoolean,
  useRiveFile,
  useRiveNumber,
  useRiveTrigger,
  useViewModelInstance,
} from "@rive-app/react-native";

export type MunchyMood = "happy" | "excited" | "yummy" | "surprised" | "thinking" | "winking";

const MOOD_TO_INDEX: Record<MunchyMood, number> = {
  happy: 0,
  excited: 1,
  yummy: 2,
  surprised: 3,
  thinking: 4,
  winking: 5,
};

export interface MunchyCostume {
  slug: string;
  frontUrl: string;
  backUrl?: string;
}

export interface MunchyMascotProps {
  /** Local require() to compiled munchy.riv asset. Omit to render fallbackImage cleanly. */
  rivSource?: number;
  /** Static 3D clay fallback image (e.g. munchy-hero-dark.webp) while munchy.riv is loading or before rigging. */
  fallbackImage?: ImageSourcePropType;
  /** Emotional state driven by Rive Solo */
  mood?: MunchyMood;
  /** Optional swappable dish costume (e.g. Laksa, Bak Chor Mee) */
  costume?: MunchyCostume | null;
  /** Bundled Singapore Noodle Collection 01 costume slug (resolved to standalone .riv + preview) */
  costumeSlug?: NoodleCostumeSlug | null;
  /** Optional normalized gaze targets (-100 to 100) */
  lookX?: number;
  lookY?: number;
  /** Render size in density-independent points */
  size?: number;
  /** Enable tap squish & haptic bounce */
  interactive?: boolean;
  /** Render Nudge-style warm aura halo + subtle orbital accents behind Munchy */
  showAura?: boolean;
  /** Render synced ground shadow beneath Munchy (defaults to true when size >= 72) */
  showShadow?: boolean;
  /** Play Nudge-style entrance hop on mount */
  entrance?: "none" | "hop";
  /** Optional callback when user taps Munchy */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface OpticalFraming {
  scale: number;
  offsetY: number;
}

function getOpticalFraming(
  size: number,
  isCostumed: boolean,
  applyArtboardFraming: boolean,
): OpticalFraming {
  if (!applyArtboardFraming) {
    return { scale: 1, offsetY: 0 };
  }
  return isCostumed
    ? { scale: 1.24, offsetY: -Math.round(size * 0.03) }
    : { scale: 1.48, offsetY: -Math.round(size * 0.09) };
}

const MunchyStage: React.FC<{
  size: number;
  mood: MunchyMood;
  interactive: boolean;
  showAura: boolean;
  showShadow: boolean;
  entrance: "none" | "hop";
  reduceMotion: boolean;
  onPress?: () => void;
  onTriggerTap?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}> = ({
  size,
  mood,
  interactive,
  showAura,
  showShadow,
  entrance,
  reduceMotion,
  onPress,
  onTriggerTap,
  style,
  testID,
  children,
}) => {
  const { palette } = useHungryTheme();

  const floatVal = useSharedValue(0);
  const breathVal = useSharedValue(0);
  const swayVal = useSharedValue(-1);
  const hopY = useSharedValue(0);
  const hopScaleX = useSharedValue(1);
  const hopScaleY = useSharedValue(1);

  const floatAmplitude = Math.max(3, Math.min(8, size * 0.04));
  const swayMaxDeg = mood === "excited" || mood === "yummy" ? 4 : 2.4;

  useEffect(() => {
    if (reduceMotion) {
      floatVal.value = 0;
      breathVal.value = 0;
      swayVal.value = 0;
      return;
    }
    floatVal.value = withRepeat(
      withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    breathVal.value = withRepeat(
      withTiming(1, { duration: 2700, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    swayVal.value = -1;
    swayVal.value = withRepeat(
      withTiming(1, { duration: 3600, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [breathVal, floatVal, reduceMotion, swayVal]);

  useEffect(() => {
    if (reduceMotion || entrance !== "hop") return;
    hopY.value = withSequence(
      withTiming(size * 0.03, { duration: 90 }),
      withSpring(-size * 0.14, { damping: 8, stiffness: 260 }),
      withSpring(0, { damping: 10, stiffness: 210 }),
    );
    hopScaleX.value = withSequence(
      withTiming(1.14, { duration: 90 }),
      withSpring(0.92, { damping: 9, stiffness: 260 }),
      withSpring(1, { damping: 10, stiffness: 200 }),
    );
    hopScaleY.value = withSequence(
      withTiming(0.84, { duration: 90 }),
      withSpring(1.12, { damping: 9, stiffness: 260 }),
      withSpring(1, { damping: 10, stiffness: 200 }),
    );
  }, [entrance, hopScaleX, hopScaleY, hopY, reduceMotion, size]);

  const handlePress = useCallback(() => {
    if (!interactive) return;
    tapHaptic();
    onTriggerTap?.();
    if (!reduceMotion) {
      hopY.value = withSequence(
        withTiming(size * 0.025, { duration: 60 }),
        withSpring(-Math.max(8, size * 0.11), { damping: 8, stiffness: 320 }),
        withSpring(0, { damping: 10, stiffness: 220 }),
      );
      hopScaleX.value = withSequence(
        withTiming(1.18, { duration: 60 }),
        withSpring(0.91, { damping: 9, stiffness: 320 }),
        withSpring(1, { damping: 10, stiffness: 220 }),
      );
      hopScaleY.value = withSequence(
        withTiming(0.82, { duration: 60 }),
        withSpring(1.13, { damping: 9, stiffness: 320 }),
        withSpring(1, { damping: 10, stiffness: 220 }),
      );
    }
    onPress?.();
  }, [hopScaleX, hopScaleY, hopY, interactive, onPress, onTriggerTap, reduceMotion, size]);

  const characterMotionStyle = useAnimatedStyle(() => {
    const translateY = -floatVal.value * floatAmplitude + hopY.value;
    const scaleX = (1 + breathVal.value * 0.028) * hopScaleX.value;
    const scaleY = (1 - breathVal.value * 0.026) * hopScaleY.value;
    const rotateDeg = reduceMotion ? 0 : swayVal.value * swayMaxDeg;
    return {
      transform: [{ translateY }, { rotate: `${rotateDeg}deg` }, { scaleX }, { scaleY }],
    };
  });

  const shadowMotionStyle = useAnimatedStyle(() => {
    const lift = floatVal.value * 0.12 + Math.max(0, -hopY.value / Math.max(1, size)) * 0.7;
    return {
      opacity: Math.max(0.06, 0.16 - lift * 0.18),
      transform: [{ scaleX: Math.max(0.72, 1 - lift * 0.65) }],
    };
  });

  const auraDotStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -floatVal.value * 3 }],
  }));

  const body = (
    <View style={[styles.container, { width: size, height: size }]}>
      {showAura ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.auraLayer]}>
          <View
            style={{
              position: "absolute",
              width: size * 1.12,
              height: size * 1.12,
              borderRadius: size * 0.56,
              backgroundColor: palette.orangeLight,
              opacity: 0.72,
            }}
          />
          <View
            style={{
              position: "absolute",
              width: size * 0.86,
              height: size * 0.86,
              borderRadius: size * 0.43,
              backgroundColor: palette.orange,
              opacity: 0.12,
            }}
          />
          <Animated.View
            style={[
              auraDotStyle,
              {
                position: "absolute",
                top: size * 0.1,
                right: size * 0.12,
                width: Math.max(5, size * 0.045),
                height: Math.max(5, size * 0.045),
                borderRadius: size,
                backgroundColor: palette.orange,
                opacity: 0.55,
              },
            ]}
          />
          <Animated.View
            style={[
              auraDotStyle,
              {
                position: "absolute",
                top: size * 0.22,
                left: size * 0.08,
                width: Math.max(4, size * 0.036),
                height: Math.max(4, size * 0.036),
                borderRadius: size,
                backgroundColor: palette.warning,
                opacity: 0.65,
              },
            ]}
          />
          <Animated.View
            style={[
              auraDotStyle,
              {
                position: "absolute",
                bottom: size * 0.22,
                right: size * 0.07,
                width: Math.max(4, size * 0.032),
                height: Math.max(4, size * 0.032),
                borderRadius: size,
                backgroundColor: palette.orangeText,
                opacity: 0.45,
              },
            ]}
          />
        </View>
      ) : null}

      {showShadow ? (
        <Animated.View
          pointerEvents="none"
          style={[
            shadowMotionStyle,
            {
              position: "absolute",
              bottom: -Math.max(2, Math.round(size * 0.025)),
              width: size * 0.54,
              height: Math.max(6, Math.round(size * 0.085)),
              borderRadius: size,
              backgroundColor: palette.text,
            },
          ]}
        />
      ) : null}

      <Animated.View style={[styles.characterWrap, characterMotionStyle]}>{children}</Animated.View>
    </View>
  );

  if (!interactive) {
    return (
      <View
        accessibilityLabel="Munchy mascot"
        testID={testID}
        style={[styles.container, { width: size, height: size }, style]}
      >
        {body}
      </View>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel="Munchy mascot"
      testID={testID}
      style={[styles.container, { width: size, height: size }, style]}
    >
      {body}
    </Pressable>
  );
};

const RiveMunchyInner: React.FC<
  Required<
    Pick<
      MunchyMascotProps,
      | "rivSource"
      | "mood"
      | "lookX"
      | "lookY"
      | "size"
      | "interactive"
      | "showAura"
      | "showShadow"
      | "entrance"
    >
  > &
    Pick<
      MunchyMascotProps,
      "costume" | "costumeSlug" | "fallbackImage" | "onPress" | "style" | "testID"
    > & {
      applyArtboardFraming: boolean;
    }
> = ({
  rivSource,
  fallbackImage,
  mood,
  costume = null,
  costumeSlug = null,
  lookX,
  lookY,
  size,
  interactive,
  showAura,
  showShadow,
  entrance,
  applyArtboardFraming,
  onPress,
  style,
  testID,
}) => {
  const referencedAssets = useMemo(() => {
    if (!costume) {
      return undefined;
    }
    const assets: Record<string, { source: { uri: string } }> = {
      costume_front: { source: { uri: costume.frontUrl } },
    };
    if (costume.backUrl) {
      assets.costume_back = { source: { uri: costume.backUrl } };
    }
    return assets;
  }, [costume]);

  const { riveFile, isLoading, error } = useRiveFile(rivSource, {
    referencedAssets,
  });

  const { instance: viewModelInstance } = useViewModelInstance(riveFile, {
    async: true,
  });

  const { setValue: setMood } = useRiveNumber("mood", viewModelInstance);
  const { setValue: setIsCostumed } = useRiveBoolean("isCostumed", viewModelInstance);
  const { setValue: setLookX } = useRiveNumber("lookX", viewModelInstance);
  const { setValue: setLookY } = useRiveNumber("lookY", viewModelInstance);
  const { trigger: triggerTap } = useRiveTrigger("onTap", viewModelInstance);
  const { trigger: triggerEquip } = useRiveTrigger("onEquip", viewModelInstance);

  useEffect(() => {
    if (!viewModelInstance) return;
    setMood(MOOD_TO_INDEX[mood]);
  }, [mood, setMood, viewModelInstance]);

  useEffect(() => {
    if (!viewModelInstance) return;
    const costumed = Boolean(costumeSlug || costume);
    setIsCostumed(costumed);
    if (costumed) {
      triggerEquip();
    }
  }, [costume, costumeSlug, setIsCostumed, triggerEquip, viewModelInstance]);

  useEffect(() => {
    if (!viewModelInstance) return;
    setLookX(Math.max(-100, Math.min(100, lookX)));
    setLookY(Math.max(-100, Math.min(100, lookY)));
  }, [lookX, lookY, setLookX, setLookY, viewModelInstance]);

  const isCostumed = Boolean(costumeSlug || costume);
  const framing = getOpticalFraming(size, isCostumed, true);
  const fallbackFraming = getOpticalFraming(size, isCostumed, applyArtboardFraming);

  if (error && fallbackImage) {
    return (
      <FallbackMunchy
        fallbackImage={fallbackImage}
        mood={mood}
        size={size}
        interactive={interactive}
        showAura={showAura}
        showShadow={showShadow}
        entrance={entrance}
        framing={fallbackFraming}
        reduceMotion={false}
        onPress={onPress}
        style={style}
        testID={testID}
      />
    );
  }

  return (
    <MunchyStage
      size={size}
      mood={mood}
      interactive={interactive}
      showAura={showAura}
      showShadow={showShadow}
      entrance={entrance}
      reduceMotion={false}
      onPress={onPress}
      onTriggerTap={triggerTap}
      style={style}
      testID={testID}
    >
      {isLoading || !riveFile ? (
        fallbackImage ? (
          <Image
            source={fallbackImage}
            style={{
              width: size,
              height: size,
              transform: [
                { translateY: fallbackFraming.offsetY },
                { scale: fallbackFraming.scale },
              ],
            }}
            resizeMode="contain"
          />
        ) : null
      ) : (
        <View
          style={[
            styles.riveCanvas,
            {
              transform: [{ translateY: framing.offsetY }, { scale: framing.scale }],
            },
          ]}
        >
          <RiveView
            file={riveFile}
            artboardName="Munchy"
            stateMachineName="MunchyStateMachine"
            dataBind={viewModelInstance ?? undefined}
            fit={Fit.Contain}
            style={styles.riveCanvas}
          />
        </View>
      )}
    </MunchyStage>
  );
};

const FallbackMunchy: React.FC<{
  fallbackImage?: ImageSourcePropType;
  mood: MunchyMood;
  size: number;
  interactive: boolean;
  showAura: boolean;
  showShadow: boolean;
  entrance: "none" | "hop";
  framing: OpticalFraming;
  reduceMotion: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}> = ({
  fallbackImage,
  mood,
  size,
  interactive,
  showAura,
  showShadow,
  entrance,
  framing,
  reduceMotion,
  onPress,
  style,
  testID,
}) => {
  const { palette } = useHungryTheme();

  return (
    <MunchyStage
      size={size}
      mood={mood}
      interactive={interactive}
      showAura={showAura}
      showShadow={showShadow}
      entrance={entrance}
      reduceMotion={reduceMotion}
      onPress={onPress}
      style={style}
      testID={testID}
    >
      {fallbackImage ? (
        <Image
          source={fallbackImage}
          style={{
            width: size,
            height: size,
            transform: [{ translateY: framing.offsetY }, { scale: framing.scale }],
          }}
          resizeMode="contain"
        />
      ) : (
        <View
          style={{
            backgroundColor: palette.orange,
            width: size * 0.72,
            height: size * 0.72,
            borderRadius: size * 0.36,
          }}
        />
      )}
    </MunchyStage>
  );
};

export const MunchyMascot: React.FC<MunchyMascotProps> = ({
  rivSource,
  fallbackImage,
  mood = "happy",
  costume = null,
  costumeSlug = null,
  lookX = 0,
  lookY = 0,
  size = 220,
  interactive = true,
  showAura = false,
  showShadow,
  entrance = "none",
  onPress,
  style,
  testID,
}) => {
  const reduceMotion = useReduceMotion();
  const costumeEntry = costumeSlug ? NOODLE_COSTUME_BY_SLUG[costumeSlug] : undefined;
  const resolvedRivSource = costumeEntry?.rivSource ?? rivSource ?? BASE_MUNCHY_RIV;
  const resolvedFallback = costumeEntry?.previewImage ?? fallbackImage ?? BASE_MUNCHY_PREVIEW;
  const resolvedShowShadow = showShadow ?? size >= 72;
  const isCostumed = Boolean(costumeSlug || costume);
  const applyArtboardFraming = Boolean(costumeEntry?.previewImage || !fallbackImage);
  const framing = getOpticalFraming(size, isCostumed, applyArtboardFraming);

  const riveUnavailable =
    reduceMotion ||
    typeof RiveView === "undefined" ||
    typeof useRiveFile !== "function" ||
    process.env.NODE_ENV === "test";

  if (!resolvedRivSource || riveUnavailable) {
    return (
      <FallbackMunchy
        fallbackImage={resolvedFallback}
        mood={mood}
        size={size}
        interactive={interactive}
        showAura={showAura}
        showShadow={resolvedShowShadow}
        entrance={entrance}
        framing={framing}
        reduceMotion={reduceMotion}
        onPress={onPress}
        style={style}
        testID={testID}
      />
    );
  }

  return (
    <RiveMunchyInner
      rivSource={resolvedRivSource}
      fallbackImage={resolvedFallback}
      mood={mood}
      costume={costume}
      costumeSlug={costumeSlug}
      lookX={lookX}
      lookY={lookY}
      size={size}
      interactive={interactive}
      showAura={showAura}
      showShadow={resolvedShowShadow}
      entrance={entrance}
      applyArtboardFraming={applyArtboardFraming}
      onPress={onPress}
      style={style}
      testID={testID}
    />
  );
};

export type MunchyEquippedAvatarProps = Omit<MunchyMascotProps, "costumeSlug" | "rivSource">;

/** Renders Munchy wearing whichever unlocked costume the user currently has equipped. */
export const MunchyEquippedAvatar: React.FC<MunchyEquippedAvatarProps> = (props) => {
  const equippedCostumeSlug = useMascotStore((state) => state.equippedCostumeSlug);
  return <MunchyMascot {...props} costumeSlug={equippedCostumeSlug} />;
};

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  auraLayer: {
    alignItems: "center",
    justifyContent: "center",
  },
  characterWrap: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  riveCanvas: {
    width: "100%",
    height: "100%",
  },
});
