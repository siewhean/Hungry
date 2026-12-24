import { memo, useMemo, useState, type PropsWithChildren } from "react";
import {
  GestureResponderEvent,
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Utensils } from "@/components/ui/appSymbolIcons";

import type { BuildingType, Coordinate } from "@/types/domain";
import { useHungryTheme } from "@/theme";
import { componentRadii } from "@/theme/tokens";
import { AccessibleImage, AppText } from "@/components/ui";
import { BuildingPin } from "./BuildingPin";
import { AppSymbol } from "@/components/ui/AppSymbol";

export interface MapViewportBounds {
  minLatitude: number;
  minLongitude: number;
  maxLatitude: number;
  maxLongitude: number;
}

export function hasLiveMapSurface() {
  return false;
}

export interface MapSurfaceMarker {
  id: string;
  label: string;
  /** Read by screen readers. Defaults to the label; clusters say how many places they hold. */
  accessibilityLabel?: string;
  coordinate: Coordinate;
  accent?: string;
  type?: BuildingType;
  isTrending?: boolean;
  /** The pin's own photo; a trending pin without one draws as a normal marker. */
  imageUrl?: string;
  /** Set on a cluster: it draws as a bubble showing this count, sized by it. */
  clusterCount?: number;
}

interface MapSurfaceProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>;
  centerCoordinate: Coordinate;
  zoomLevel?: number;
  markers?: MapSurfaceMarker[];
  selectedMarkerId?: string;
  currentLocation?: Coordinate;
  onMarkerPress?: (markerId: string) => void;
  onMapPress?: (coordinate: Coordinate) => void;
  onZoomChange?: (zoom: number) => void;
  onViewportMoving?: () => void;
  onViewportChange?: (viewport: {
    centerCoordinate: Coordinate;
    zoom: number;
    bounds: MapViewportBounds;
  }) => void;
  cameraPadding?: {
    paddingTop?: number;
    paddingBottom?: number;
    paddingLeft?: number;
    paddingRight?: number;
  };
}

function projectCoordinate(
  coordinate: Coordinate,
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  },
) {
  const lngSpan = Math.max(bounds.maxLng - bounds.minLng, 0.0025);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, 0.0025);
  const x = ((coordinate.longitude - bounds.minLng) / lngSpan) * 100;
  const y = (1 - (coordinate.latitude - bounds.minLat) / latSpan) * 100;

  return {
    left: `${Math.min(92, Math.max(8, x))}%` as `${number}%`,
    top: `${Math.min(86, Math.max(12, y))}%` as `${number}%`,
  };
}

function unprojectCoordinate(
  point: { x: number; y: number },
  frame: { width: number; height: number },
  bounds: {
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  },
): Coordinate {
  const lngSpan = Math.max(bounds.maxLng - bounds.minLng, 0.0025);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, 0.0025);
  const xRatio = Math.min(1, Math.max(0, point.x / Math.max(frame.width, 1)));
  const yRatio = Math.min(1, Math.max(0, point.y / Math.max(frame.height, 1)));

  return {
    longitude: bounds.minLng + xRatio * lngSpan,
    latitude: bounds.maxLat - yRatio * latSpan,
  } as Coordinate;
}

export function MarkerVisual({
  label,
  accent,
  selected,
  type,
  zoomLevel = 15,
  isTrending,
  imageUrl,
  clusterCount,
}: {
  label: string;
  accent: string;
  selected: boolean;
  type?: BuildingType;
  zoomLevel?: number;
  isTrending?: boolean;
  imageUrl?: string;
  clusterCount?: number;
}) {
  const { componentRadii, palette, radii, spacing, shadows } = useHungryTheme();
  const showLabel = selected || zoomLevel >= 15.5;

  if (clusterCount !== undefined) {
    const size = clusterCount >= 100 ? 52 : clusterCount >= 10 ? 44 : 36;
    return (
      <View
        testID="map-cluster-bubble"
        style={[
          {
            alignItems: "center",
            backgroundColor: accent,
            borderColor: palette.surface,
            borderRadius: size / 2,
            borderWidth: 3,
            height: size,
            justifyContent: "center",
            width: size,
          },
          shadows.floating,
        ]}
      >
        <AppText variant="bodySmallBold" style={{ color: palette.white }}>
          {clusterCount > 999 ? "999+" : String(clusterCount)}
        </AppText>
      </View>
    );
  }

  if (isTrending && imageUrl) {
    return (
      <View style={{ alignItems: "center", gap: spacing[1] }}>
        <View
          style={[
            {
              width: 56,
              height: 56,
              borderRadius: componentRadii.card,
              borderWidth: 3,
              borderColor: palette.orange,
              backgroundColor: palette.surface,
              overflow: "hidden",
            },
            shadows.floating,
          ]}
        >
          <AccessibleImage source={imageUrl} style={{ flex: 1 }} contentFit="cover" decorative />
        </View>
        {showLabel && (
          <View
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.orange,
              borderRadius: radii.pill,
              borderWidth: 1,
              paddingHorizontal: spacing[2],
              paddingVertical: 4,
              ...shadows.floating,
            }}
          >
            <AppText variant="micro" style={{ color: palette.text, fontWeight: "800" }}>
              {label}
            </AppText>
          </View>
        )}
      </View>
    );
  }

  if (type) {
    return <BuildingPin name={label} type={type} selected={selected} />;
  }

  return (
    <View style={{ alignItems: "center", gap: spacing[1] }}>
      <View
        style={[
          styles.markerBody,
          {
            backgroundColor: accent,
            borderColor: selected ? palette.surface : `${accent}40`,
            borderRadius: componentRadii.iconButton,
            width: selected ? 44 : 36,
            height: selected ? 44 : 36,
            transform: [],
          },
          selected ? shadows.floating : undefined,
        ]}
      >
        <AppSymbol
          name="fork.knife"
          fallback={Utensils}
          size={selected ? 24 : 18}
          color={palette.surface}
        />
      </View>
      {showLabel ? (
        <View
          style={{
            backgroundColor: selected ? palette.surface : palette.surfaceTranslucent,
            borderColor: selected ? palette.orange : palette.border,
            borderRadius: radii.pill,
            borderWidth: 1,
            paddingHorizontal: spacing[2],
            paddingVertical: 4,
            minWidth: 84,
            ...shadows.floating,
          }}
        >
          <AppText
            variant="micro"
            style={{
              color: palette.text,
              fontFamily: selected ? "Nunito_800ExtraBold" : "Nunito_700Bold",
              textAlign: "center",
            }}
            numberOfLines={1}
          >
            {label}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

const MapMarkerButton = memo(function MapMarkerButton({
  marker,
  selected,
  zoomLevel,
  fallbackAccent,
  onPress,
  style,
}: {
  marker: MapSurfaceMarker;
  selected: boolean;
  zoomLevel?: number;
  fallbackAccent: string;
  onPress?: (markerId: string) => void;
  style: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={marker.accessibilityLabel ?? marker.label}
      accessibilityState={{ selected }}
      hitSlop={4}
      onPress={() => onPress?.(marker.id)}
      style={style}
    >
      <MarkerVisual
        label={marker.label}
        accent={marker.accent ?? fallbackAccent}
        selected={selected}
        type={marker.type}
        zoomLevel={zoomLevel}
        isTrending={marker.isTrending}
        imageUrl={marker.imageUrl}
        clusterCount={marker.clusterCount}
      />
    </Pressable>
  );
});

function UserPuck() {
  const { palette, radii } = useHungryTheme();

  return (
    <View style={styles.userPuckOuter}>
      <View
        style={[
          styles.userPuckHalo,
          {
            backgroundColor: `${palette.navy}12`,
            borderRadius: radii.pill,
            height: 36,
            width: 36,
          },
        ]}
      />
      <View
        style={[
          styles.userPuckInner,
          {
            backgroundColor: palette.navy,
            borderColor: palette.surface,
            borderRadius: radii.pill,
            height: 14,
            width: 14,
          },
        ]}
      />
    </View>
  );
}

/** Web-safe fallback map surface that avoids importing native-only Mapbox modules. */
export function MapSurface({
  style,
  centerCoordinate,
  markers,
  selectedMarkerId,
  currentLocation,
  onMarkerPress,
  onMapPress,
  cameraPadding,
}: MapSurfaceProps) {
  const { palette, radii } = useHungryTheme();
  const [frame, setFrame] = useState({ width: 1, height: 1 });

  const containerStyle = useMemo(
    () => ({
      paddingTop: cameraPadding?.paddingTop ?? 0,
      paddingBottom: cameraPadding?.paddingBottom ?? 0,
      paddingLeft: cameraPadding?.paddingLeft ?? 0,
      paddingRight: cameraPadding?.paddingRight ?? 0,
    }),
    [cameraPadding],
  );

  const coordinates = useMemo(
    () => [
      centerCoordinate,
      ...(Array.isArray(markers) ? markers.map((marker) => marker.coordinate) : []),
      ...(currentLocation ? [currentLocation] : []),
    ],
    [centerCoordinate, currentLocation, markers],
  );

  const bounds = useMemo(() => {
    const latitudes = coordinates.map((item) => item.latitude);
    const longitudes = coordinates.map((item) => item.longitude);

    if (latitudes.length === 0 || longitudes.length === 0) {
      return {
        minLat: centerCoordinate.latitude - 0.004,
        maxLat: centerCoordinate.latitude + 0.004,
        minLng: centerCoordinate.longitude - 0.004,
        maxLng: centerCoordinate.longitude + 0.004,
      };
    }

    return {
      minLat: Math.min(...latitudes) - 0.004,
      maxLat: Math.max(...latitudes) + 0.004,
      minLng: Math.min(...longitudes) - 0.004,
      maxLng: Math.max(...longitudes) + 0.004,
    };
  }, [coordinates, centerCoordinate]);

  return (
    <View
      style={[styles.wrapper, { backgroundColor: palette.mapBg }, style]}
      accessibilityLabel="Map surface"
    >
      <View
        style={[styles.map, { backgroundColor: palette.bgSoft }, containerStyle]}
        onLayout={(event: LayoutChangeEvent) => {
          setFrame({
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
          });
        }}
        onStartShouldSetResponder={() => Boolean(onMapPress)}
        onResponderRelease={(event: GestureResponderEvent) => {
          if (!onMapPress) return;
          const coordinate = unprojectCoordinate(
            { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY },
            frame,
            bounds,
          );
          onMapPress(coordinate);
        }}
      >
        <View
          style={[
            styles.road,
            {
              backgroundColor: palette.mapRoadPrimary,
              borderRadius: radii.pill,
              left: -20,
              top: 90,
              transform: [{ rotate: "13deg" }],
              width: 240,
            },
          ]}
        />
        <View
          style={[
            styles.road,
            {
              backgroundColor: palette.mapRoadSecondary,
              borderRadius: radii.pill,
              right: -32,
              top: 56,
              transform: [{ rotate: "-18deg" }],
              width: 210,
            },
          ]}
        />
        <View
          style={[
            styles.road,
            {
              backgroundColor: palette.mapRoadPrimary,
              borderRadius: radii.pill,
              bottom: 92,
              left: 24,
              transform: [{ rotate: "7deg" }],
              width: 300,
            },
          ]}
        />
        <View
          style={[
            styles.verticalRoad,
            {
              backgroundColor: palette.mapRoadSecondary,
              borderRadius: radii.pill,
              left: "52%",
            },
          ]}
        />

        {markers?.map((marker) => {
          const position = projectCoordinate(marker.coordinate, bounds);
          return (
            <MapMarkerButton
              key={marker.id}
              marker={marker}
              selected={marker.id === selectedMarkerId}
              fallbackAccent={palette.orange}
              onPress={onMarkerPress}
              style={[styles.absoluteMarker, position]}
            />
          );
        })}

        {currentLocation ? (
          <View style={[styles.absoluteMarker, projectCoordinate(currentLocation, bounds)]}>
            <UserPuck />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    overflow: "hidden",
  },
  map: {
    flex: 1,
  },
  road: {
    position: "absolute",
    height: 18,
  },
  verticalRoad: {
    position: "absolute",
    top: 56,
    bottom: 56,
    width: 12,
  },
  absoluteMarker: {
    position: "absolute",
    marginLeft: -20,
    marginTop: -20,
  },
  markerBody: {
    alignItems: "center",
    borderWidth: 2,
    justifyContent: "center",
    transform: [{ rotate: "-45deg" }],
  },
  userPuckOuter: {
    alignItems: "center",
    justifyContent: "center",
    width: 22,
    height: 22,
  },
  userPuckHalo: {
    position: "absolute",
    width: 22,
    height: 22,
  },
  userPuckInner: {
    width: 12,
    height: 12,
    borderWidth: 2,
  },
});
