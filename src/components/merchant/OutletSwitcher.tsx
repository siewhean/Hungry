import React, { useRef, useCallback } from "react";
import { View, Pressable } from "react-native";
import { BottomSheetModal } from "@gorhom/bottom-sheet";
import { ChevronDown, Store, CheckCircle2 } from "@/components/ui/appSymbolIcons";

import { useHungryTheme } from "@/theme";
import { AppText, BottomSheet, Chip } from "@/components/ui";
import { useMerchantStore, getActiveOutlet } from "@/store/useMerchantStore";
import { formatBusinessType } from "@/features/merchant/merchantReadiness";

export const OutletSwitcher: React.FC = () => {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const bottomSheetRef = useRef<BottomSheetModal>(null);
  const account = useMerchantStore((state) => state.account);
  const activeOutlet = useMerchantStore(getActiveOutlet);
  const setActiveOutlet = useMerchantStore((state) => state.setActiveOutlet);

  const handlePresentModalPress = useCallback(() => {
    bottomSheetRef.current?.present();
  }, []);

  // Nothing to switch to with one outlet.
  if (!account || !activeOutlet || account.outlets.length <= 1) return null;

  return (
    <>
      <Chip
        label={activeOutlet.name}
        accessibilityLabel={`Switch outlet, current outlet ${activeOutlet.name}`}
        accessibilityHint="Opens the outlet switcher"
        leftIcon={<Store size={14} color={palette.text} />}
        rightIcon={<ChevronDown size={14} color={palette.text} />}
        onPress={handlePresentModalPress}
        style={{ maxWidth: "100%" }}
      />

      <BottomSheet
        ref={bottomSheetRef}
        snapPoints={["40%", "60%"]}
        accessibilityLabel="Switch outlet"
      >
        <View style={{ gap: spacing[4], paddingBottom: spacing[6] }}>
          <View style={{ marginBottom: spacing[2] }}>
            <AppText variant="h2">Switch outlet</AppText>
            <AppText tone="secondary">Select a business location to manage</AppText>
          </View>

          <View style={{ gap: spacing[2] }}>
            {account.outlets.map((outlet) => {
              const isActive = outlet.id === activeOutlet.id;
              return (
                <Pressable
                  key={outlet.id}
                  onPress={() => {
                    setActiveOutlet(outlet.id);
                    bottomSheetRef.current?.dismiss();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${isActive ? "Current outlet" : "Switch to outlet"} ${outlet.name}`}
                  accessibilityHint="Changes the active merchant outlet"
                  accessibilityState={{ selected: isActive }}
                  style={({ pressed }) => [
                    {
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    },
                    {
                      backgroundColor: isActive
                        ? palette.orangeLight
                        : pressed
                          ? palette.bgSoft
                          : palette.surface,
                      borderColor: isActive ? palette.orange : palette.border,
                      borderRadius: componentRadii.card,
                      borderWidth: 1,
                      padding: spacing[4],
                    },
                  ]}
                >
                  <View
                    style={{ flexDirection: "row", alignItems: "center", gap: spacing[3], flex: 1 }}
                  >
                    <Store size={20} color={isActive ? palette.orange : palette.text} />
                    <View style={{ flex: 1 }}>
                      <AppText
                        style={{
                          fontWeight: "700",
                          color: isActive ? palette.orange : palette.text,
                        }}
                      >
                        {outlet.name}
                      </AppText>
                      <AppText variant="micro" tone={isActive ? "accent" : "secondary"}>
                        {formatBusinessType(outlet.businessType)}
                        {outlet.unitNumber ? ` · ${outlet.unitNumber}` : ""}
                      </AppText>
                    </View>
                  </View>
                  {isActive && <CheckCircle2 size={20} color={palette.orange} />}
                </Pressable>
              );
            })}
          </View>
        </View>
      </BottomSheet>
    </>
  );
};
