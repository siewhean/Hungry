import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { View } from "react-native";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { AppText, Button, Skeleton } from "@/components/ui";
import { useRequireAccount } from "@/features/auth/useRequireAccount";
import { findPublicProfileByHandle, type PublicHandleProfile } from "@/lib/services/profileHandle";
import { rememberProfileInvite } from "@/features/profile/pendingProfileIdentity";
import { useFollowPress } from "@/features/profile/useFollowPress";
import { reportError } from "@/lib/monitoring/reportError";
import { useProfileStore } from "@/store/useProfileStore";
import { useSessionStore } from "@/store/useSessionStore";
import { useSocialStore } from "@/store/useSocialStore";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "HandleLink">;

export function ProfileHandleLinkScreen({ navigation, route }: Props) {
  const { handle, invite } = route.params;
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  const viewerId = useProfileStore((state) => state.profile.id);
  const followedUserIds = useSocialStore((state) => state.followedUserIds);
  const requestedUserIds = useSocialStore((state) => state.requestedUserIds);
  const requireAccount = useRequireAccount();
  const follow = useFollowPress();
  const [target, setTarget] = useState<PublicHandleProfile | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openingAccount, setOpeningAccount] = useState(false);

  useEffect(() => {
    let active = true;
    setTarget(undefined);
    setFailed(false);
    void findPublicProfileByHandle(handle)
      .then((profile) => {
        if (!active) return;
        if (profile && !invite) {
          navigation.replace("UserProfile", {
            authorId: profile.id,
            authorName: profile.displayName,
            authorAvatarUrl: profile.avatarUrl ?? undefined,
          });
        } else {
          setTarget(profile);
        }
      })
      .catch((error) => {
        reportError(error, { screen: "HandleLink", action: "load_profile" });
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt, handle, invite, isAuthenticated, navigation]);

  const openProfile = () => {
    if (!target) return;
    navigation.navigate("UserProfile", {
      authorId: target.id,
      authorName: target.displayName,
      authorAvatarUrl: target.avatarUrl ?? undefined,
    });
  };

  const openAccount = async () => {
    if (!target) return;
    setOpeningAccount(true);
    try {
      await rememberProfileInvite(target.id);
      requireAccount(`Join ${target.displayName} on Hungry`, {
        name: "HandleLink",
        params: { handle, invite: true },
      });
    } catch (error) {
      reportError(error, { screen: "HandleLink", action: "prepare_invite" });
      setFailed(true);
    } finally {
      setOpeningAccount(false);
    }
  };

  const self = target?.id === viewerId;

  return (
    <ProfileScreenShell title={invite ? "Hungry invite" : "Profile"}>
      {failed ? (
        <>
          <AppText>{"Couldn't open this link."}</AppText>
          <Button label="Retry" onPress={() => setAttempt((value) => value + 1)} />
        </>
      ) : target === undefined ? (
        <View accessibilityLabel={invite ? "Opening invite…" : "Opening profile…"}>
          <Skeleton width="100%" height={120} />
        </View>
      ) : target === null ? (
        <AppText>{invite ? "This invite is unavailable." : "This profile is unavailable."}</AppText>
      ) : (
        <>
          <AppText variant="h2" accessibilityRole="header">
            {target.displayName}
          </AppText>
          <AppText tone="secondary">@{target.handle}</AppText>
          {!isAuthenticated ? (
            <Button
              label="Create a free account"
              disabled={openingAccount}
              onPress={() => void openAccount()}
            />
          ) : !self && !followedUserIds[target.id] && !requestedUserIds[target.id] ? (
            <Button
              label={`Follow ${target.displayName}`}
              onPress={() =>
                follow({
                  userId: target.id,
                  name: target.displayName,
                  avatarUrl: target.avatarUrl ?? undefined,
                })
              }
            />
          ) : null}
          <Button label="View profile" variant="secondary" onPress={openProfile} />
        </>
      )}
    </ProfileScreenShell>
  );
}
