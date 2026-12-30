import { useState } from "react";
import { View } from "react-native";

import { AppSymbol, AppText, Button } from "@/components/ui";
import { successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { useMascotStore } from "@/store/useMascotStore";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { isVisitCheckInDue, useVisitCheckInStore } from "@/store/useVisitCheckInStore";
import { useHungryTheme } from "@/theme";

/**
 * Lightweight 2–24h post-Directions check-in banner:
 * "Did you try <Dish>?" -> marks tried, feeds taste learning, and counts toward 20-distinct-dish costume unlocks.
 */
export function VisitCheckInBanner() {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const pendingVisit = useVisitCheckInStore((state) => state.pendingVisit);
  const dismissVisitCheckIn = useVisitCheckInStore((state) => state.dismissVisitCheckIn);
  const completeVisitCheckIn = useVisitCheckInStore((state) => state.completeVisitCheckIn);
  const setDishTried = useProfileStore((state) => state.setDishTried);
  const showToast = useUIStore((state) => state.showToast);
  const [busy, setBusy] = useState(false);

  if (!pendingVisit || !isVisitCheckInDue(pendingVisit)) {
    return null;
  }

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setDishTried(pendingVisit.dishId, true);
      useMascotStore.getState().recordDishTry({
        id: pendingVisit.dishId,
        name: pendingVisit.dishName,
        category: pendingVisit.category,
        tags: pendingVisit.tags,
      });
      completeVisitCheckIn();
      successHaptic();
      showToast({ message: `Marked ${pendingVisit.dishName} as tried.`, tone: "success" });
    } catch (error) {
      // The banner stays up so the diner can try again; the failure is said, not swallowed.
      reportError(error, { surface: "visit_checkin_banner", action: "mark_tried" });
      showToast({ message: "Couldn't mark it as tried. Try again.", tone: "warning" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View
      testID="visit-checkin-banner"
      style={[
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          borderRadius: radii.lg,
          borderWidth: 1,
          gap: spacing[2.5],
          padding: spacing[3],
        },
        componentCornerCurve,
      ]}
    >
      <View style={{ alignItems: "center", flexDirection: "row", gap: spacing[2] }}>
        <AppSymbol color={palette.orange} name="location" size={18} />
        <View style={{ flex: 1 }}>
          <AppText variant="bodySmallBold">Did you try {pendingVisit.dishName}?</AppText>
          <AppText numberOfLines={1} tone="secondary" variant="micro">
            At {pendingVisit.venueName} — helps tune your Taste Palette
          </AppText>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        <Button
          label="Yes, tried it"
          loading={busy}
          onPress={() => void handleConfirm()}
          size="sm"
          style={{ flex: 1 }}
          testID="visit-checkin-confirm"
        />
        <Button
          label="Not yet"
          onPress={dismissVisitCheckIn}
          size="sm"
          style={{ flex: 1 }}
          testID="visit-checkin-dismiss"
          variant="secondary"
        />
      </View>
    </View>
  );
}
