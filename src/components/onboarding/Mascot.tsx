import { BaoAvatarStill, BaoMascot } from "@/components/mascot/BaoMascot";
import { onboardingMotion, type MascotPose } from "@/features/onboarding/mascot";
import { useReduceMotion } from "@/hooks/useReduceMotion";
import { useMascotStore } from "@/store/useMascotStore";

export function Mascot({
  pose,
  size = 64,
  reactionKey,
  showAura = false,
  testID,
  accessibilityLabel,
}: {
  pose: MascotPose;
  size?: number;
  reactionKey?: string | number;
  showAura?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const look = useMascotStore((state) => state.equippedBaoLook);
  const reduceMotion = useReduceMotion();
  const motion = onboardingMotion(pose, reactionKey);
  if (!motion || reduceMotion) {
    return (
      <BaoAvatarStill
        look={look}
        size={size}
        accessibilityLabel={accessibilityLabel}
        testID={testID}
      />
    );
  }
  return (
    <BaoMascot
      look={look}
      interactive={false}
      showAura={showAura}
      size={size}
      testID={testID}
      accessibilityLabel={accessibilityLabel}
      motion={motion}
      reactionKey={reactionKey}
    />
  );
}
