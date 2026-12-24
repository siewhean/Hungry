import { useState } from "react";
import { Pressable, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { LocateFixed } from "@/components/ui/appSymbolIcons";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppText, Button, GlassSurface } from "@/components/ui";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { reportError } from "@/lib/monitoring/reportError";
import { useLocationStore } from "@/store/useLocationStore";
import { useHungryTheme } from "@/theme";
import { AppSymbol } from "@/components/ui/AppSymbol";

/**
 * Asked before anything that needs "near you": the device location first, a place search when
 * the diner would rather not share it. Once either lands in the location store, the screen that
 * shows this re-renders with a real position and the gate goes away by itself.
 */
export function LocationGate({
  title,
  body,
  source,
  row = false,
  hideIcon = false,
}: {
  title: string;
  body: string;
  /** Which screen asked, for analytics. */
  source: "decide" | "map";
  /** One slim line over a map: the title, `body` as the place-search link, and the button. */
  row?: boolean;
  /** Set when the screen already shows a picture above the question. */
  hideIcon?: boolean;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { palette, radii, spacing } = useHungryTheme();
  const grantLocation = useLocationStore((state) => state.grantLocation);
  const [isAsking, setIsAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  const askForLocation = async () => {
    setIsAsking(true);
    setFailed(false);
    trackAnalyticsEvent("location_gate_choice", { source, choice: "use_my_location" });
    try {
      const granted = await grantLocation();
      if (!granted) setFailed(true);
    } catch (error) {
      reportError(error, { screen: "LocationGate", action: "grant_location" });
      setFailed(true);
    } finally {
      setIsAsking(false);
    }
  };

  const searchPlace = () => {
    trackAnalyticsEvent("location_gate_choice", { source, choice: "search_place" });
    navigation.navigate("OnboardingStack", { screen: "ManualLocationPicker" });
  };

  if (row) {
    return (
      <GlassSurface
        variant="elevated"
        borderRadius={radii.lg}
        style={{
          alignItems: "center",
          flexDirection: "row",
          flexWrap: "wrap",
          gap: spacing[2],
          minHeight: 56,
          paddingHorizontal: spacing[3],
          paddingVertical: spacing[2],
        }}
        testID="location-gate"
      >
        <View style={{ flexBasis: 100, flexGrow: 1, flexShrink: 1 }}>
          <AppText variant="bodySmallBold" accessibilityLiveRegion="polite">
            {failed ? "Couldn't get your location" : title}
          </AppText>
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 4, bottom: 14, left: 12, right: 12 }}
            onPress={searchPlace}
            style={{ alignSelf: "flex-start" }}
          >
            <AppText variant="bodySmall" style={{ color: palette.orangeText }}>
              {body}
            </AppText>
          </Pressable>
        </View>
        <Button
          label="Use my location"
          size="sm"
          fullWidth={false}
          loading={isAsking}
          onPress={() => void askForLocation()}
        />
      </GlassSurface>
    );
  }

  return (
    <View style={{ gap: spacing[4] }} testID="location-gate">
      {hideIcon ? null : (
        <View
          style={{
            alignItems: "center",
            alignSelf: "flex-start",
            backgroundColor: palette.orangeLight,
            borderRadius: radii.pill,
            height: 56,
            justifyContent: "center",
            width: 56,
          }}
        >
          <AppSymbol name="location" fallback={LocateFixed} size={28} color={palette.orange} />
        </View>
      )}
      <View style={{ gap: spacing[2] }} accessible accessibilityRole="header">
        <AppText variant="h1">{title}</AppText>
        <AppText tone="secondary">{body}</AppText>
      </View>
      {failed ? (
        <AppText accessibilityRole="alert" tone="accent" variant="bodySmall">
          We couldn&apos;t get your location. Search for a place instead, or turn location on in
          Settings.
        </AppText>
      ) : null}
      <Button label="Use my location" loading={isAsking} onPress={() => void askForLocation()} />
      <Button label="Search for a place" variant="secondary" onPress={searchPlace} />
    </View>
  );
}
