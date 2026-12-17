import { Modal, Pressable, View } from "react-native";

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
 * and unlocks a new Munchy costume.
 */
export function CostumeUnlockModal({ onOpenWardrobe }: CostumeUnlockModalProps) {
  const { componentCornerCurve, palette, radii, spacing } = useHungryTheme();
  const pendingUnlockSlug = useMascotStore((state) => state.pendingUnlockSlug);
  const equipCostume = useMascotStore((state) => state.equipCostume);
  const dismissUnlockModal = useMascotStore((state) => state.dismissUnlockModal);

  if (!pendingUnlockSlug) return null;
  const costume = NOODLE_COSTUME_BY_SLUG[pendingUnlockSlug];
  if (!costume) return null;

  return (
    <Modal animationType="fade" onRequestClose={dismissUnlockModal} transparent visible>
      <Pressable
        onPress={dismissUnlockModal}
        style={{
          alignItems: "center",
          backgroundColor: palette.overlay,
          flex: 1,
          justifyContent: "center",
          padding: spacing[5],
        }}
      >
        <Pressable
          onPress={(event) => event.stopPropagation()}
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
            size={212}
            entrance="hop"
            showAura
            interactive
          />
          <AppText style={{ textAlign: "center" }} variant="h2">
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
              label="Not now"
              onPress={dismissUnlockModal}
              testID="costume-unlock-dismiss"
              variant="ghost"
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
