import { Modal, View } from "react-native";

import { AppText, Button } from "@/components/ui";
import { MunchyMascot } from "@/features/paywall/MunchyMascot";
import { NOODLE_COSTUME_BY_SLUG } from "@/features/paywall/munchyCostumes";
import { COSTUME_UNLOCK_TARGET } from "@/features/paywall/munchyCostumeMeta";
import { useMascotStore } from "@/store/useMascotStore";
import { useHungryTheme } from "@/theme";

interface CostumeUnlockModalProps {
  onOpenWardrobe: () => void;
}

/**
 * Celebratory modal shown when a diner tries 20 distinct dishes of a Singapore Noodle type
 * and unlocks a new Munchy costume. Unlocks queue up: closing one shows the next.
 */
export function CostumeUnlockModal({ onOpenWardrobe }: CostumeUnlockModalProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const pendingUnlockSlug = useMascotStore((state) => state.pendingUnlockSlug);
  const waitingAfterThis = useMascotStore((state) =>
    Math.max(0, state.pendingUnlockQueue.length - 1),
  );
  const equipCostume = useMascotStore((state) => state.equipCostume);
  const dismissUnlockModal = useMascotStore((state) => state.dismissUnlockModal);

  if (!pendingUnlockSlug) return null;
  const costume = NOODLE_COSTUME_BY_SLUG[pendingUnlockSlug];
  if (!costume) return null;

  return (
    <Modal
      key={pendingUnlockSlug}
      animationType="fade"
      onRequestClose={dismissUnlockModal}
      transparent
      visible
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: palette.overlay,
          flex: 1,
          justifyContent: "center",
          padding: spacing[5],
        }}
      >
        <View
          testID="costume-unlock-modal"
          style={[
            {
              alignItems: "center",
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: radii.xl,
              borderWidth: 1,
              gap: spacing[3],
              maxWidth: 360,
              padding: spacing[5],
              width: "100%",
            },
            componentCornerCurve,
          ]}
        >
          <MunchyMascot
            costumeSlug={costume.slug}
            mood="excited"
            size={180}
            interactive={false}
            accessibilityLabel={`Munchy wearing the ${costume.name} outfit`}
          />
          <AppText accessibilityRole="header" style={{ textAlign: "center" }} variant="h2">
            You unlocked {costume.name} Munchy!
          </AppText>
          <AppText style={{ textAlign: "center" }} tone="secondary" variant="bodySmall">
            You tried {COSTUME_UNLOCK_TARGET} different {costume.name} dishes. Wear it now or switch
            outfits anytime in your Profile wardrobe.
          </AppText>
          <View style={{ gap: spacing[2], width: "100%" }}>
            <Button
              label="Equip now"
              onPress={() => {
                equipCostume(costume.slug);
                dismissUnlockModal();
              }}
              testID="costume-unlock-equip"
            />
            <Button
              label="View wardrobe"
              onPress={() => {
                dismissUnlockModal();
                onOpenWardrobe();
              }}
              testID="costume-unlock-wardrobe"
              variant="secondary"
            />
            <Button
              label={waitingAfterThis > 0 ? "Next unlock" : "Later"}
              onPress={dismissUnlockModal}
              testID="costume-unlock-later"
              variant="ghost"
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
