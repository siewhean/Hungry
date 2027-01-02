import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AppState, Linking, ScrollView, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useEffect, useState } from "react";

import { NearbyRings } from "@/components/onboarding/NearbyRings";
import { OnboardingTopBar } from "@/components/onboarding/OnboardingTopBar";
import { AppSymbol, type AppSymbolName, AppText, Button } from "@/components/ui";
import { nextOnboardingRoute } from "@/features/onboarding/flowRoutes";
import { useExperimentVariant } from "@/lib/experiments/experiments";
import { reportError } from "@/lib/monitoring/reportError";
import { useLocationStore } from "@/store/useLocationStore";
import { useHungryTheme } from "@/theme";
import { OnboardingHeader } from "./OnboardingHeader";
import { OnboardingProgress, trackOnboardingStepViewed } from "./OnboardingProgress";
import type { OnboardingStackParamList } from "./OnboardingStack";
import {
  ONBOARDING_ACTIONS_BOTTOM_PADDING,
  ONBOARDING_ACTIONS_GAP,
  ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
} from "./layoutConstants";

type Props = NativeStackScreenProps<OnboardingStackParamList, "LocationPermission">;

const FEATURE_ROWS = [
  {
    key: "nearby",
    title: "Nearby dish discovery",
    icon: "dish" as AppSymbolName,
  },
  {
    key: "navigation",
    title: "Directions",
    icon: "directions" as AppSymbolName,
  },
  {
    key: "favourites",
    title: "Local favourites",
    icon: "rating" as AppSymbolName,
  },
] as const;

// The short primer keeps the two benefits that sell location; Directions works without it.
const COMPACT_ROW_TITLES: Record<string, string> = {
  nearby: "Dishes and stalls near you",
  favourites: "What diners nearby rate highly",
};

export function LocationPermissionScreen({ navigation }: Props) {
  const { palette, spacing } = useHungryTheme();
  const { height, width } = useWindowDimensions();
  const grantLocation = useLocationStore((state) => state.grantLocation);
  const manualLocation = useLocationStore((state) => state.manualLocation);
  const [isContinuing, setIsContinuing] = useState(false);
  // The OS no longer shows the prompt after a permanent denial; offer Settings.
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  // Why the phone cannot ask again; shown next to the buttons, never as a toast over them.
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const primer = useExperimentVariant("onboarding_location_primer_v1");
  const compact = primer === "test";

  useEffect(() => {
    trackOnboardingStepViewed("location");
  }, []);

  // Step 2 of onboarding; the optional taste quiz comes next.
  const next = () => {
    navigation.navigate(nextOnboardingRoute("LocationPermission"));
  };

  const pickAreaInstead = (message: string) => {
    navigation.navigate("ManualLocationPicker", { mode: "onboarding", notice: message });
  };

  const readPermission = async (): Promise<{ status?: string; canAskAgain?: boolean }> => {
    try {
      const Location = require("expo-location") as {
        getForegroundPermissionsAsync?: () => Promise<{ status: string; canAskAgain?: boolean }>;
      };
      return (await Location.getForegroundPermissionsAsync?.()) ?? {};
    } catch {
      return {};
    }
  };

  // Back from Settings: if location is now allowed, the blocked state ends.
  useEffect(() => {
    if (!permissionBlocked) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      void readPermission().then((permission) => {
        if (permission.status === "granted") setPermissionBlocked(false);
      });
    });
    return () => subscription.remove();
  }, [permissionBlocked]);

  const openSettings = () =>
    void Linking.openSettings().catch((error: unknown) =>
      reportError(error, { screen: "LocationPermission", action: "open_settings" }),
    );
  // Blocked by the phone, Continue can do nothing; Settings is the way forward.
  const showSettingsPrimary = permissionBlocked && !manualLocation;

  const allowDeviceLocation = async () => {
    try {
      const granted = await grantLocation();
      // They went back while the phone looked for a fix: do not pull them forward again.
      if (!navigation.isFocused()) return;
      if (granted) {
        next();
        return;
      }
      const permission = await readPermission();
      if (permission.status === "granted") {
        pickAreaInstead("We couldn't get a GPS fix. Pick your area instead.");
        return;
      }
      if (permission.canAskAgain === false) {
        // The phone will not ask again: stay here and offer Settings or an area, side by side.
        setPermissionBlocked(true);
        setBlockedNotice("Location is off for Hungry. Turn it on in Settings, or pick your area.");
        return;
      }
      pickAreaInstead("No problem. Pick your area instead; you can turn location on anytime.");
    } catch (error) {
      reportError(error, { screen: "LocationPermission", action: "allow_location" });
      pickAreaInstead("We couldn't get your location. Pick your area instead.");
    }
  };

  const onContinue = async () => {
    if (isContinuing) {
      return;
    }

    setIsContinuing(true);
    if (manualLocation) {
      next();
      setIsContinuing(false);
      return;
    }

    await allowDeviceLocation();
    setIsContinuing(false);
  };

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: palette.bg }}
      edges={["top", "left", "right", "bottom"]}
    >
      <View style={{ flex: 1 }}>
        <OnboardingTopBar
          backLabel="Back to welcome"
          backHint="Returns to the welcome screen"
          onBack={() => {
            if (navigation.canGoBack()) {
              navigation.goBack();
            } else {
              navigation.navigate("OnboardingWelcome");
            }
          }}
        >
          <OnboardingProgress step="location" />
        </OnboardingTopBar>

        {/* The content scrolls (large text sizes); the buttons stay pinned below it. */}
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            gap: spacing[3],
            paddingHorizontal: spacing[3],
            paddingTop: spacing[2],
            paddingBottom: spacing[6],
          }}
        >
          <View style={{ gap: spacing[2] }}>
            <View style={{ alignItems: "center" }}>
              <NearbyRings size={Math.min(width - spacing[12], height * 0.36)} />
            </View>
            <OnboardingHeader
              title="Discover the best bites around you."
              subtitle="We use your location to show stalls near you. If you say no, you can pick an area instead."
            />
          </View>

          {/* The picture explains location; these only name what it is used for. */}
          <View style={{ flexDirection: "row", gap: spacing[2] }}>
            {FEATURE_ROWS.filter((row) => !compact || row.key in COMPACT_ROW_TITLES).map((row) => (
              <FeatureCard
                key={row.key}
                icon={row.icon}
                title={(compact && COMPACT_ROW_TITLES[row.key]) || row.title}
              />
            ))}
          </View>
        </ScrollView>

        <View
          style={{
            backgroundColor: palette.bg,
            gap: ONBOARDING_ACTIONS_GAP,
            paddingTop: spacing[3],
            paddingBottom: ONBOARDING_ACTIONS_BOTTOM_PADDING,
            paddingHorizontal: ONBOARDING_ACTIONS_HORIZONTAL_PADDING,
          }}
        >
          {blockedNotice && permissionBlocked ? (
            <AppText
              variant="bodySmall"
              tone="secondary"
              accessibilityRole="alert"
              style={{ textAlign: "center" }}
            >
              {blockedNotice}
            </AppText>
          ) : null}
          {showSettingsPrimary ? (
            <Button
              label="Open settings"
              accessibilityHint="Opens Settings to turn on location for Hungry"
              onPress={openSettings}
            />
          ) : (
            <Button
              // Apple: one button before the system prompt, and not named "Allow" like the prompt's
              // own. Saying no there opens the area picker, so nobody is stuck.
              label="Continue"
              accessibilityHint={
                manualLocation ? undefined : "Shows your phone's location permission prompt"
              }
              onPress={onContinue}
              loading={isContinuing}
            />
          )}
          {/* An area is picked, so Continue leads; Settings stays one tap away. */}
          {permissionBlocked && manualLocation ? (
            <Button
              label="Open settings"
              variant="ghost"
              accessibilityHint="Opens Settings to turn on location for Hungry"
              onPress={openSettings}
            />
          ) : null}
          {manualLocation ? (
            <Button
              label={`Selected location: ${manualLocation}`}
              variant="secondary"
              onPress={() => navigation.navigate("ManualLocationPicker", { mode: "onboarding" })}
              accessibilityLabel={`Edit selected location, currently ${manualLocation}`}
            />
          ) : showSettingsPrimary ? (
            <Button
              label="Pick my area"
              variant="secondary"
              onPress={() => navigation.navigate("ManualLocationPicker", { mode: "onboarding" })}
            />
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

function FeatureCard({ icon, title }: { icon: AppSymbolName; title: string }) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: palette.bgSoft,
        borderRadius: componentRadii.card,
        flex: 1,
        gap: spacing[1],
        padding: spacing[3],
      }}
    >
      <AppSymbol name={icon} color={palette.textSecondary} size={22} />
      <AppText variant="bodySmallBold" style={{ textAlign: "center" }}>
        {title}
      </AppText>
    </View>
  );
}
