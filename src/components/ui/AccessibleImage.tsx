import { Image, type ImageProps } from "expo-image";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AccessibilityInfo } from "react-native";

import { HUNGRY_LOGO_ICON } from "@/constants/brandAssets";
import { stableCacheKeyForUri } from "@/lib/images/stableCacheKey";
import { useUIStore } from "@/store/useUIStore";

// One shared read of the system Reduce Motion setting for every image, so a long list does not
// ask the system once per photo.
let systemReduceMotion = false;
const reduceMotionListeners = new Set<() => void>();
let reduceMotionWatching = false;
function watchSystemReduceMotion() {
  if (reduceMotionWatching) return;
  reduceMotionWatching = true;
  const update = (enabled: boolean) => {
    if (enabled === systemReduceMotion) return;
    systemReduceMotion = enabled;
    reduceMotionListeners.forEach((listener) => listener());
  };
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then(update)
    .catch(() => undefined);
  AccessibilityInfo.addEventListener?.("reduceMotionChanged", update);
}
function subscribeReduceMotion(listener: () => void) {
  watchSystemReduceMotion();
  reduceMotionListeners.add(listener);
  return () => {
    reduceMotionListeners.delete(listener);
  };
}
const getSystemReduceMotion = () => systemReduceMotion;

/** Images appear without a fade when the diner asked for less motion, in Hungry or in the system. */
function useImageFadeOff(): boolean {
  const appReduced = useUIStore((state) => state.reducedMotionEnabled);
  const systemReduced = useSyncExternalStore(
    subscribeReduceMotion,
    getSystemReduceMotion,
    getSystemReduceMotion,
  );
  return Boolean(appReduced || systemReduced);
}

type SharedAccessibleImageProps = Omit<
  ImageProps,
  | "accessible"
  | "accessibilityElementsHidden"
  | "accessibilityHint"
  | "accessibilityLabel"
  | "accessibilityRole"
  | "importantForAccessibility"
>;

type MeaningfulImageProps = SharedAccessibleImageProps & {
  accessibilityLabel: string;
  accessibilityHint?: string;
  decorative?: false;
};

type DecorativeImageProps = SharedAccessibleImageProps & {
  decorative: true;
  accessibilityLabel?: never;
  accessibilityHint?: never;
};

export type AccessibleImageProps = (MeaningfulImageProps | DecorativeImageProps) & {
  /** Shown in place of the photo if it fails to load; the photo fades in when it does load. */
  fallback?: ReactNode;
};

/**
 * Photos stay decoded in memory as well as on disk, so one that was prefetched (or seen a moment
 * ago) shows at once when it scrolls into view instead of being read and decoded from disk again.
 */
const DEFAULT_CACHE_POLICY = "memory-disk" as const;

/** How long a photo takes to fade in when the caller gave a fallback. */
const FALLBACK_FADE_MS = 150;

/** A signed storage URL gets a cacheKey that survives re-signing (see stableCacheKey). */
function withStableCacheKey(source: ImageProps["source"]): ImageProps["source"] {
  if (!source || typeof source !== "object" || Array.isArray(source) || !("uri" in source)) {
    return source;
  }
  if (source.cacheKey) return source;
  const cacheKey = stableCacheKeyForUri(source.uri);
  return cacheKey ? { ...source, cacheKey } : source;
}

/**
 * Accessibility contract:
 * - Meaningful images must provide a specific `accessibilityLabel`.
 * - Decorative images must set `decorative` so screen readers skip repeated visual texture.
 * - Do not pass raw `expo-image` renders from production UI unless a source contract excludes it.
 */
export function AccessibleImage(props: AccessibleImageProps) {
  if (props.fallback !== undefined) return <ImageWithFallback {...props} />;
  return <PlainAccessibleImage {...props} />;
}

function ImageWithFallback({ fallback, onError, transition, ...props }: AccessibleImageProps) {
  const uri =
    props.source && typeof props.source === "object" && "uri" in props.source
      ? props.source.uri
      : undefined;
  const [failedUri, setFailedUri] = useState<string | undefined>();
  // A new photo gets a fresh try.
  useEffect(() => {
    setFailedUri(undefined);
  }, [uri]);
  if (failedUri !== undefined && failedUri === uri) return <>{fallback}</>;
  return (
    <PlainAccessibleImage
      {...(props as AccessibleImageProps)}
      transition={transition ?? FALLBACK_FADE_MS}
      onError={(event) => {
        setFailedUri(uri ?? "");
        onError?.(event);
      }}
    />
  );
}

function PlainAccessibleImage(incomingProps: AccessibleImageProps) {
  const fadeOff = useImageFadeOff();
  const props = (
    fadeOff && incomingProps.transition ? { ...incomingProps, transition: 0 } : incomingProps
  ) as AccessibleImageProps;
  const resolvedSource = withStableCacheKey(
    props.source &&
      typeof props.source === "object" &&
      "uri" in props.source &&
      props.source.uri ===
        "https://raw.githubusercontent.com/siewhean/Hungry/main/assets/images/Logo/hungry_logo_icon_transparent.png"
      ? HUNGRY_LOGO_ICON
      : props.source,
  );

  const resolvedUri =
    resolvedSource &&
    typeof resolvedSource === "object" &&
    !Array.isArray(resolvedSource) &&
    "uri" in resolvedSource
      ? resolvedSource.uri
      : undefined;

  if (props.decorative) {
    const { decorative: _decorative, source: _source, fallback: _fallback, ...imageProps } = props;
    return (
      <Image
        source={resolvedSource}
        {...imageProps}
        cachePolicy={imageProps.cachePolicy ?? DEFAULT_CACHE_POLICY}
        recyclingKey={imageProps.recyclingKey ?? resolvedUri}
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
    );
  }

  const {
    decorative: _decorative,
    accessibilityLabel,
    accessibilityHint,
    source: _source,
    fallback: _fallback,
    ...imageProps
  } = props;
  return (
    <Image
      source={resolvedSource}
      {...imageProps}
      cachePolicy={imageProps.cachePolicy ?? DEFAULT_CACHE_POLICY}
      recyclingKey={imageProps.recyclingKey ?? resolvedUri}
      accessible
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityRole="image"
    />
  );
}
