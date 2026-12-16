import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ImageSourcePropType,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { tapHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
} from "react-native-reanimated";
import { useReduceMotion } from "@/hooks/useReduceMotion";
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

/** The bundled still of Munchy, shown whenever no other picture is given and Rive cannot draw. */
export const DEFAULT_MUNCHY_STILL =
  require("../../../assets/rive/munchy_reference_happy.webp") as ImageSourcePropType;

export interface MunchyCostume {
  slug: string;
  frontUrl: string;
  backUrl?: string;
}

export interface MunchyMascotProps {
  /** Local require() to compiled munchy.riv asset. Omit to render fallbackImage cleanly. */
  rivSource?: number;
  /** Static 3D clay fallback image while munchy.riv is loading or when it cannot load. */
  fallbackImage?: ImageSourcePropType;
  /** Emotional state driven by Rive Solo */
  mood?: MunchyMood;
  /**
   * Optional swappable dish costume (e.g. Laksa, Bak Chor Mee) loaded into the one base rig as
   * referenced assets. When set it wins over `costumeSlug`, so switching outfits never reloads a
   * .riv file.
   */
  costume?: MunchyCostume | null;
  /** Bundled Singapore Noodle Collection 01 costume slug (resolved to standalone .riv + preview) */
  costumeSlug?: NoodleCostumeSlug | null;
  /** Optional normalized gaze targets (-100 to 100) */
  lookX?: number;
  lookY?: number;
  /** Render size in density-independent points */
  size?: number;
  /** Enable tap squish & haptic bounce. A non-interactive Munchy is an image, not a button. */
  interactive?: boolean;
  /** Optional callback when user taps Munchy */
  onPress?: () => void;
  /** What a screen reader says; defaults to "Munchy". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The outer box. A tappable Munchy is a button; a decorative one is an image, so it never nests
 * a button inside another control (for example the Profile wardrobe card).
 */
const MunchyFrame: React.FC<{
  interactive: boolean;
  label: string;
  size: number;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: React.ReactNode;
}> = ({ interactive, label, size, onPress, style, testID, children }) => {
  const frameStyle = [styles.container, { width: size, height: size }, style];
  if (!interactive) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={frameStyle}
        testID={testID}
      >
        {children}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Makes Munchy react"
      style={frameStyle}
      testID={testID}
    >
      {children}
    </Pressable>
  );
};

const MunchyStill: React.FC<{ source: ImageSourcePropType; size: number }> = ({ source, size }) => (
  <AccessibleImage
    decorative
    source={source as never}
    style={{ width: size, height: size, borderRadius: size / 2 }}
    contentFit="contain"
  />
);

type RiveMunchyInnerProps = Required<
  Pick<
    MunchyMascotProps,
    "rivSource" | "mood" | "lookX" | "lookY" | "size" | "interactive" | "accessibilityLabel"
  >
> &
  Pick<MunchyMascotProps, "costume" | "onPress" | "style" | "testID"> & {
    costumed: boolean;
    fallbackImage: ImageSourcePropType;
    /** Called once the file has loaded or failed, so a newer layer can replace an older one. */
    onSettled?: () => void;
  };

const RiveMunchyInner: React.FC<RiveMunchyInnerProps> = ({
  rivSource,
  fallbackImage,
  mood,
  costume = null,
  costumed,
  lookX,
  lookY,
  size,
  interactive,
  accessibilityLabel,
  onPress,
  onSettled,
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

  const { instance: viewModelInstance } = useViewModelInstance(riveFile ?? undefined, {
    async: true,
  });

  const { setValue: setMood } = useRiveNumber("mood", viewModelInstance);
  const { setValue: setIsCostumed } = useRiveBoolean("isCostumed", viewModelInstance);
  const { setValue: setLookX } = useRiveNumber("lookX", viewModelInstance);
  const { setValue: setLookY } = useRiveNumber("lookY", viewModelInstance);
  const { trigger: triggerTap } = useRiveTrigger("onTap", viewModelInstance);
  const { trigger: triggerEquip } = useRiveTrigger("onEquip", viewModelInstance);

  // Report a broken rig once; people keep seeing the still picture instead of a spinner.
  const reportedRef = useRef(false);
  useEffect(() => {
    if (error && !reportedRef.current) {
      reportedRef.current = true;
      reportError(error, { area: "munchy_rive_load" });
    }
  }, [error]);

  useEffect(() => {
    if (!isLoading) onSettled?.();
  }, [isLoading, onSettled]);

  useEffect(() => {
    if (!viewModelInstance) return;
    setMood(MOOD_TO_INDEX[mood]);
  }, [mood, setMood, viewModelInstance]);

  useEffect(() => {
    if (!viewModelInstance) return;
    setIsCostumed(costumed);
    if (costumed) {
      triggerEquip();
    }
  }, [costumed, setIsCostumed, triggerEquip, viewModelInstance]);

  useEffect(() => {
    if (!viewModelInstance) return;
    setLookX(Math.max(-100, Math.min(100, lookX)));
    setLookY(Math.max(-100, Math.min(100, lookY)));
  }, [lookX, lookY, setLookX, setLookY, viewModelInstance]);

  const handlePress = useCallback(() => {
    tapHaptic();
    triggerTap();
    onPress?.();
  }, [onPress, triggerTap]);

  if (error || !riveFile) {
    // Loading or failed: the bundled still, never an endless spinner.
    return (
      <MunchyFrame
        interactive={interactive && !error}
        label={accessibilityLabel}
        size={size}
        onPress={handlePress}
        style={style}
        testID={testID}
      >
        <MunchyStill source={fallbackImage} size={size} />
      </MunchyFrame>
    );
  }

  return (
    <MunchyFrame
      interactive={interactive}
      label={accessibilityLabel}
      size={size}
      onPress={handlePress}
      style={style}
      testID={testID}
    >
      <RiveView
        file={riveFile}
        artboardName="Munchy"
        stateMachineName="MunchyStateMachine"
        dataBind={viewModelInstance ?? undefined}
        fit={Fit.Contain}
        style={styles.riveCanvas}
      />
    </MunchyFrame>
  );
};

const FallbackMunchy: React.FC<{
  fallbackImage: ImageSourcePropType;
  size: number;
  interactive: boolean;
  accessibilityLabel: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}> = ({ fallbackImage, size, interactive, accessibilityLabel, onPress, style, testID }) => {
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: scaleX.value }, { scaleY: scaleY.value }],
  }));

  const handlePress = useCallback(() => {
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
  }, [onPress, scaleX, scaleY]);

  return (
    <MunchyFrame
      interactive={interactive}
      label={accessibilityLabel}
      size={size}
      onPress={handlePress}
      style={style}
      testID={testID}
    >
      <Animated.View style={[styles.fallbackWrap, animatedStyle]}>
        <MunchyStill source={fallbackImage} size={size} />
      </Animated.View>
    </MunchyFrame>
  );
};

/**
 * Switching a bundled costume swaps the .riv file. The previous Munchy stays on screen until the
 * new file has loaded in a hidden layer, so there is no flash back to the still picture.
 */
const RiveMunchySwitcher: React.FC<RiveMunchyInnerProps> = (props) => {
  const { rivSource } = props;
  const [shownSource, setShownSource] = useState(rivSource);
  const settlePending = useCallback(() => setShownSource(rivSource), [rivSource]);

  if (shownSource === rivSource) {
    return <RiveMunchyInner key={rivSource} {...props} />;
  }
  return (
    <View style={{ width: props.size, height: props.size }}>
      <RiveMunchyInner key={shownSource} {...props} rivSource={shownSource} />
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, styles.hiddenLayer]}
      >
        <RiveMunchyInner
          key={rivSource}
          {...props}
          interactive={false}
          onSettled={settlePending}
          testID={undefined}
        />
      </View>
    </View>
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
  accessibilityLabel = "Munchy",
  style,
  testID,
}) => {
  const reduceMotion = useReduceMotion();
  // A `costume` rides on the one base rig; only a bundled slug swaps to its standalone file.
  const costumeEntry = !costume && costumeSlug ? NOODLE_COSTUME_BY_SLUG[costumeSlug] : undefined;
  const resolvedRivSource = costumeEntry?.rivSource ?? rivSource ?? BASE_MUNCHY_RIV;
  const resolvedFallback = costumeEntry?.previewImage ?? fallbackImage ?? DEFAULT_MUNCHY_STILL;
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
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={style}
        testID={testID}
      />
    );
  }

  return (
    <RiveMunchySwitcher
      rivSource={resolvedRivSource}
      fallbackImage={resolvedFallback}
      mood={mood}
      costume={costume}
      costumed={Boolean(costume || costumeEntry)}
      lookX={lookX}
      lookY={lookY}
      size={size}
      interactive={interactive}
      accessibilityLabel={accessibilityLabel}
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
  hiddenLayer: {
    opacity: 0,
  },
});
