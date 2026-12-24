import React, { useContext, useEffect, useId, useRef, useState } from "react";
import { NavigationContext } from "@react-navigation/native";
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import {
  Fit,
  RiveView,
  useRiveFile,
  useRiveTrigger,
  useViewModelInstance,
} from "@rive-app/react-native";

import { AccessibleImage } from "@/components/ui/AccessibleImage";
import { BAO_LOOK_META, type BaoLookSlug } from "@/features/mascot/baoAssets";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { tapHaptic } from "@/lib/haptics";
import { useHungryTheme } from "@/theme";

export interface BaoMascotProps {
  motion?: "BaoChoice" | "BaoWave" | "BaoCheer" | "BaoIdle";
  reactionKey?: string | number;
  look?: BaoLookSlug;
  size?: number;
  interactive?: boolean;
  showAura?: boolean;
  showShadow?: boolean;
  entrance?: "none" | "hop";
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

export interface BaoAvatarStillProps {
  testID?: string;
  look?: BaoLookSlug;
  size?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

function useOptionalNavFocus(): boolean {
  const nav = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => (nav ? nav.isFocused() : true));
  useEffect(() => {
    if (!nav) return undefined;
    setFocused(nav.isFocused());
    const unsubFocus = nav.addListener("focus", () => setFocused(true));
    const unsubBlur = nav.addListener("blur", () => setFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [nav]);
  return focused;
}

/**
 * Lightweight static transparent Bao still for list rows, thumbnails, and wardrobe tiles.
 * Avoids mounting extra Rive views (each compact .riv decodes a ~36 MiB RGBA sheet).
 */
export function BaoAvatarStill({
  look = "classic",
  testID,
  size = 44,
  accessibilityLabel,
  style,
}: BaoAvatarStillProps) {
  const meta = BAO_LOOK_META[look] ?? BAO_LOOK_META.classic;
  return (
    <View
      testID={testID}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {accessibilityLabel ? (
        <AccessibleImage
          source={meta.stillAsset}
          style={{ width: size, height: size }}
          contentFit="contain"
          accessibilityLabel={accessibilityLabel}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <AccessibleImage
          source={meta.stillAsset}
          style={{ width: size, height: size }}
          contentFit="contain"
          decorative
          accessibilityIgnoresInvertColors
        />
      )}
    </View>
  );
}

/**
 * Live interactive Rive Bao mascot following the rive/bao/README.md runtime contract:
 * artboard "Bao", state machine "MunchyStateMachine", default ViewModel "MunchyViewModel",
 * and triggers "onTap" / "onEquip". Keep at most one live BaoMascot mounted per screen.
 */
export function BaoMascot({
  motion,
  reactionKey,
  look = "classic",
  size = 120,
  interactive = true,
  showAura = false,
  showShadow,
  entrance = "none",
  onPress,
  style,
  testID,
  accessibilityLabel,
}: BaoMascotProps) {
  const { palette } = useHungryTheme();
  const reduceMotion = useReduceMotion();
  const isFocused = useOptionalNavFocus();
  const meta = BAO_LOOK_META[look] ?? BAO_LOOK_META.classic;
  const resolvedShadow = showShadow ?? size >= 72;
  const auraId = useId().replace(/:/g, "");

  const { riveFile, isLoading, error } = useRiveFile(meta.riveAsset);
  const { instance: viewModelInstance } = useViewModelInstance(riveFile, { async: true });
  const { trigger: triggerTap } = useRiveTrigger("onTap", viewModelInstance);
  const { trigger: triggerEquip } = useRiveTrigger("onEquip", viewModelInstance);

  const [runtimeFailed, setRuntimeFailed] = useState(false);
  const prevLookRef = useRef<BaoLookSlug | null>(null);

  useEffect(() => {
    setRuntimeFailed(false);
  }, [meta.riveAsset]);

  useEffect(() => {
    if (!viewModelInstance) return;
    if (prevLookRef.current !== null && prevLookRef.current !== look) {
      const raf = requestAnimationFrame(() => triggerEquip());
      prevLookRef.current = look;
      return () => cancelAnimationFrame(raf);
    }
    prevLookRef.current = look;
    return undefined;
  }, [look, triggerEquip, viewModelInstance]);

  // A restored choice, a render, or a late file load must never replay feedback.
  const lastChoice = useRef(reactionKey);
  useEffect(() => {
    const previous = lastChoice.current;
    lastChoice.current = reactionKey;
    if (
      motion !== "BaoChoice" ||
      previous === undefined ||
      reactionKey === undefined ||
      previous === reactionKey ||
      !isFocused ||
      reduceMotion ||
      !viewModelInstance ||
      runtimeFailed
    )
      return;
    try {
      triggerTap();
    } catch {
      setRuntimeFailed(true);
    }
  }, [motion, reactionKey, isFocused, reduceMotion, viewModelInstance, runtimeFailed, triggerTap]);

  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);
  const translateY = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion || entrance !== "hop") return;
    translateY.value = 10;
    scaleX.value = 0.92;
    scaleY.value = 0.92;
    translateY.value = withSpring(0, { damping: 14, stiffness: 220 });
    scaleX.value = withSpring(1, { damping: 13, stiffness: 220 });
    scaleY.value = withSpring(1, { damping: 13, stiffness: 220 });
  }, [entrance, reduceMotion, scaleX, scaleY, translateY]);

  const stageMotionStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: translateY.value },
      { scaleX: scaleX.value },
      { scaleY: scaleY.value },
    ],
  }));

  const handlePress = () => {
    if (!interactive) return;
    tapHaptic();
    if (!reduceMotion) {
      try {
        triggerTap();
      } catch {
        // Rive trigger may be unavailable before ViewModel binds.
      }
    }
    onPress?.();
  };

  const showStaticFallback =
    reduceMotion || Boolean(error) || runtimeFailed || isLoading || !riveFile || !viewModelInstance;
  const auraSize = Math.round(size * 1.18);

  const stageBody = (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          width: size,
          height: size,
          alignItems: "center",
          justifyContent: "center",
        },
        stageMotionStyle,
      ]}
    >
      {showAura ? (
        <View
          pointerEvents="none"
          style={[
            styles.auraWrap,
            {
              width: auraSize,
              height: auraSize,
              left: (size - auraSize) / 2,
              top: (size - auraSize) / 2,
            },
          ]}
        >
          <Svg width={auraSize} height={auraSize} viewBox="0 0 100 100">
            <Defs>
              <RadialGradient id={`bao-aura-${auraId}`} cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor={palette.orange} stopOpacity={0.22} />
                <Stop offset="65%" stopColor={palette.orangeLight} stopOpacity={0.1} />
                <Stop offset="100%" stopColor={palette.bg} stopOpacity={0} />
              </RadialGradient>
            </Defs>
            <Rect width="100" height="100" fill={`url(#bao-aura-${auraId})`} />
          </Svg>
        </View>
      ) : null}

      {resolvedShadow ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: Math.max(2, Math.round(size * 0.04)),
            width: Math.round(size * 0.56),
            height: Math.max(6, Math.round(size * 0.09)),
            borderRadius: 999,
            backgroundColor: palette.navy,
            opacity: 0.14,
          }}
        />
      ) : null}

      {showStaticFallback ? (
        <AccessibleImage
          source={meta.stillAsset}
          style={{ width: size, height: size }}
          contentFit="contain"
          decorative
          accessibilityIgnoresInvertColors
        />
      ) : (
        <RiveView
          file={riveFile}
          artboardName="Bao"
          key={motion}
          stateMachineName={motion ?? "MunchyStateMachine"}
          dataBind={viewModelInstance}
          paused={!isFocused}
          frameRate={size <= 64 ? 30 : 60}
          fit={Fit.Contain}
          onError={() => setRuntimeFailed(true)}
          style={styles.riveCanvas}
        />
      )}
    </Animated.View>
  );

  if (!interactive && !onPress) {
    return (
      <View
        testID={testID}
        accessibilityLabel={accessibilityLabel ?? meta.fullName}
        accessible={Boolean(accessibilityLabel)}
        style={[
          { width: size, height: size, alignItems: "center", justifyContent: "center" },
          style,
        ]}
      >
        {stageBody}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${meta.fullName}, tap to interact`}
      onPress={handlePress}
      style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, style]}
    >
      {stageBody}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  auraWrap: {
    position: "absolute",
  },
  riveCanvas: {
    width: "100%",
    height: "100%",
  },
});
