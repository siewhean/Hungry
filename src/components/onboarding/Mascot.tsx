import { MunchyEquippedAvatar, type MunchyMood } from "@/features/paywall/MunchyMascot";
import { MASCOT_POSE_IMAGES, type MascotPose } from "@/features/onboarding/mascot";

const POSE_TO_MOOD: Record<MascotPose, MunchyMood> = {
  wave: "happy",
  clipboard: "happy",
  thinking: "thinking",
  sweating: "surprised",
  phone: "winking",
  cooking: "yummy",
  celebrate: "excited",
  heart: "yummy",
};

/** Renders Rive Munchy in the onboarding pose's matching mood. */
export function Mascot({ pose, size = 64 }: { pose: MascotPose; size?: number }) {
  return (
    <MunchyEquippedAvatar
      fallbackImage={MASCOT_POSE_IMAGES[pose]}
      interactive={false}
      mood={POSE_TO_MOOD[pose]}
      size={size}
    />
  );
}
