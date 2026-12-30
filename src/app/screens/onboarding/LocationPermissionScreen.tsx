import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { AppState, Linking, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useEffect, useState } from "react";

import { LocationHomePreview } from "@/components/onboarding/LocationHomePreview";
import { Mascot } from "@/components/onboarding/Mascot";
import {
  AppSymbol,
  type AppSymbolName,
  AppText,
  Button,
  CircularGlassButton,
} from "@/components/ui";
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
    description: "Find trending laksa or hidden gem pastries just steps away.",
    icon: "dish" as AppSymbolName,
    iconTone: "orangeText" as const,
    iconBgTone: "orangeLight" as const,
  },
  {
    key: "navigation",
    title: "Directions",
    description: "Open directions to a stall's centre or mall in your maps app.",
    icon: "directions" as AppSymbolName,
    iconTone: "warningText" as const,
    iconBgTone: "amberLight" as const,
  },
  {
    key: "favourites",
    title: "Local favourites",
    description: "See what diners near you rate highly right now.",
    icon: "rating" as AppSymbolName,
    iconTone: "textSecondary" as const,
    iconBgTone: "surface" as const,
  },
] as const;

const COMPACT_ROW_TITLES: Record<string, string> = {
  nearby: "Dishes and stalls near you",
  favourites: "What diners nearby rate highly",
};

export function LocationPermissionScreen({ navigation }: Props) {
  const { palette, spacing } = useHungryTheme();
  const grantLocation = useLocationStore((state) => state.grantLocation);
  const manualLocation = useLocationStore((state) => state.manualLocation);
  const [isContinuing, setIsContinuing] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);
  const primer = useExperimentVariant("onboarding_location_primer_v1");
  const compact = primer === "test";

  useEffect(() => {
    trackOnboardingStepViewed("location");
  }, []);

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
  const showSettingsPrimary = permissionBlocked && !manualLocation;

  const allowDeviceLocation = async () => {
    try {
      const granted = await grantLocation();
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
    if (isContinuing) return;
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
        <View
          style={{
            alignItems: "center",
            backgroundColor: palette.bg,
            flexDirection: "row",
            gap: spacing[2],
            minHeight: 56,
            paddingHorizontal: spacing[4],
            paddingVertical: spacing[2],
          }}
        >
          <CircularGlassButton
            icon="back"
            accessibilityLabel="Back to welcome"
            onPress={() => navigation.goBack()}
          />
          <View style={{ flex: 1 }}>
            <OnboardingProgress step="location" />
          </View>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            flexGrow: 1,
            gap: spacing[3],
            paddingHorizontal: spacing[5],
            paddingBottom: spacing[4],
            paddingTop: spacing[1],
          }}
        >
          <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[3] }}>
            <Mascot pose="clipboard" size={compact ? 56 : 64} testID="location-bao-mascot" />
            <View style={{ flex: 1 }}>
              <OnboardingHeader
                typedLineId="location"
                title="Discover the best bites around you."
                subtitle="We use your location to show stalls near you. You can change it anytime."
              />
            </View>
          </View>

          <LocationHomePreview
            areaLabel={manualLocation ?? "Jurong West"}
            isLiveGps={!manualLocation}
            compact
          />

          <View style={{ gap: spacing[2] }}>
            {compact
              ? FEATURE_ROWS.filter((row) => row.key in COMPACT_ROW_TITLES).map(
                  ({ key, ...row }) => (
                    <FeatureCard
                      key={key}
                      {...row}
                      title={COMPACT_ROW_TITLES[key] ?? row.title}
                      description=""
                    />
                  ),
                )
              : FEATURE_ROWS.map(({ key, ...row }) => <FeatureCard key={key} {...row} />)}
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
              variant="primary"
            />
          ) : (
            <Button
              label={manualLocation ? "Continue" : "Allow location"}
              accessibilityHint={
                manualLocation ? undefined : "Shows your phone's location permission prompt"
              }
              onPress={onContinue}
              loading={isContinuing}
              variant="primary"
            />
          )}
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
          ) : (
            <Button
              label={showSettingsPrimary ? "Pick my area" : "Pick my area instead"}
              variant="secondary"
              disabled={isContinuing}
              onPress={() => navigation.navigate("ManualLocationPicker", { mode: "onboarding" })}
            />
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

function FeatureCard({
  icon,
  iconTone,
  iconBgTone,
  title,
  description,
}: {
  icon: AppSymbolName;
  iconTone: "orangeText" | "warningText" | "textSecondary";
  iconBgTone: "orangeLight" | "amberLight" | "surface";
  title: string;
  description: string;
}) {
  const { palette, radii, spacing } = useHungryTheme();

  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: palette.bgSoft,
        borderRadius: radii.lg,
        flexDirection: "row",
        gap: spacing[3],
        minHeight: description ? 74 : 58,
        paddingHorizontal: spacing[4],
        paddingVertical: spacing[3],
      }}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette[iconBgTone],
          borderRadius: radii.pill,
          height: 42,
          justifyContent: "center",
          width: 42,
        }}
      >
        <AppSymbol name={icon} color={palette[iconTone]} size={20} />
      </View>
      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <AppText variant="bodyBold">{title}</AppText>
        {description ? (
          <AppText variant="micro" tone="secondary">
            {description}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}
