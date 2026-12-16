import React, { useCallback, useEffect, useMemo } from "react";
import {
  ActivityIndicator,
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
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useHungryTheme } from "@/theme";
import { BASE_MUNCHY_RIV, NOODLE_COSTUME_BY_SLUG } from "@/features/paywall/munchyCostumes";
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
  /** Optional callback when user taps Munchy */
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

const RiveMunchyInner: React.FC<
  Required<
    Pick<MunchyMascotProps, "rivSource" | "mood" | "lookX" | "lookY" | "size" | "interactive">
  > &
    Pick<
      MunchyMascotProps,
      "costume" | "costumeSlug" | "fallbackImage" | "onPress" | "style" | "testID"
    >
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

  const { palette } = useHungryTheme();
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

  const handlePress = useCallback(() => {
    if (!interactive) return;
    tapHaptic();
    triggerTap();
    onPress?.();
  }, [interactive, onPress, triggerTap]);

  if (error && fallbackImage) {
    return (
      <FallbackMunchy
        fallbackImage={fallbackImage}
        size={size}
        interactive={interactive}
        onPress={onPress}
        style={style}
      />
    );
  }

  const content =
    isLoading || !riveFile ? (
      fallbackImage ? (
        <Image
          source={fallbackImage}
          style={{ width: size, height: size, borderRadius: size / 2 }}
          resizeMode="contain"
        />
      ) : (
        <ActivityIndicator color={palette.orange} />
      )
    ) : (
      <RiveView
        file={riveFile}
        artboardName="Munchy"
        stateMachineName="MunchyStateMachine"
        dataBind={viewModelInstance ?? undefined}
        fit={Fit.Contain}
        style={styles.riveCanvas}
      />
    );

  if (!interactive) {
    return (
      <View
        accessibilityLabel="Munchy mascot"
        style={[styles.container, { width: size, height: size }, style]}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel="Munchy mascot"
      style={[styles.container, { width: size, height: size }, style]}
    >
      {content}
    </Pressable>
  );
};

const FallbackMunchy: React.FC<{
  fallbackImage?: ImageSourcePropType;
  size: number;
  interactive: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}> = ({ fallbackImage, size, interactive, onPress, style }) => {
  const { palette } = useHungryTheme();
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
  }));

  const handlePress = useCallback(() => {
    if (!interactive) return;
    tapHaptic();
    scaleX.value = withSequence(
      withSpring(1.1, { damping: 10, stiffness: 320 }),
      withSpring(1, { damping: 12, stiffness: 220 }),
    );
    scaleY.value = withSequence(
      withSpring(0.88, { damping: 10, stiffness: 320 }),
      withSpring(1, { damping: 12, stiffness: 220 }),
    );
    onPress?.();
  }, [interactive, onPress, scaleX, scaleY]);

  const fallbackBody = (
    <Animated.View style={[styles.fallbackWrap, animatedStyle]}>
      {fallbackImage ? (
        <Image
          source={fallbackImage}
          style={{ width: size, height: size, borderRadius: size / 2 }}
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
    </Animated.View>
  );

  if (!interactive) {
    return (
      <View
        accessibilityLabel="Munchy mascot"
        style={[styles.container, { width: size, height: size }, style]}
      >
        {fallbackBody}
      </View>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel="Munchy mascot"
      style={[styles.container, { width: size, height: size }, style]}
    >
      {fallbackBody}
    </Pressable>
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
  onPress,
  style,
}) => {
  const reduceMotion = useReduceMotion();
  const costumeEntry = costumeSlug ? NOODLE_COSTUME_BY_SLUG[costumeSlug] : undefined;
  const resolvedRivSource = costumeEntry?.rivSource ?? rivSource ?? BASE_MUNCHY_RIV;
  const resolvedFallback = costumeEntry?.previewImage ?? fallbackImage;
  const riveUnavailable =
    reduceMotion ||
    typeof RiveView === "undefined" ||
    typeof useRiveFile !== "function" ||
    process.env.NODE_ENV === "test";

  if (!resolvedRivSource || riveUnavailable) {
    return (
      <FallbackMunchy
        fallbackImage={resolvedFallback}
        size={size}
        interactive={interactive}
        onPress={onPress}
        style={style}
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
      onPress={onPress}
      style={style}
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
  },
  riveCanvas: {
    width: "100%",
    height: "100%",
  },
  fallbackWrap: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
});
