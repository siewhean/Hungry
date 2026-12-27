import { useCallback, useState } from "react";
import { Share, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";

import { AppText, Button, Input, Skeleton } from "@/components/ui";
import {
  claimProfileHandle,
  getOwnProfileHandle,
  inviteProfileUrl,
  isValidProfileHandle,
  normalizeProfileHandle,
  profileHandleError,
} from "@/lib/services/profileHandle";
import { reportError } from "@/lib/monitoring/reportError";
import { useHungryTheme } from "@/theme";

export function ProfileHandleEditor({ userId }: { userId: string }) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const [savedHandle, setSavedHandle] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState<string | null>(null);
  const [loadingFailed, setLoadingFailed] = useState(false);
  const [loadingAttempt, setLoadingAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; warning: boolean } | null>(null);
  const value = draft ?? savedHandle ?? "";
  const nextHandle = normalizeProfileHandle(value);

  useFocusEffect(
    useCallback(() => {
      let focused = true;
      setLoadingFailed(false);
      void getOwnProfileHandle(userId)
        .then((result) => {
          if (focused) setSavedHandle(result);
        })
        .catch((error) => {
          reportError(error, { screen: "EditProfile", action: "load_handle" });
          if (focused) setLoadingFailed(true);
        });
      return () => {
        focused = false;
      };
    }, [userId, loadingAttempt]),
  );

  const save = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const result = await claimProfileHandle(nextHandle);
      if (result !== "saved") {
        setFeedback({ text: profileHandleError(result), warning: true });
        return;
      }
      setSavedHandle(nextHandle);
      // Something typed while this was saving is kept.
      setDraft((current) => (current === draft ? null : current));
      setFeedback({ text: "Handle saved.", warning: false });
    } catch (error) {
      reportError(error, { screen: "EditProfile", action: "claim_handle" });
      setFeedback({ text: "Couldn't save your handle. Try again.", warning: true });
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    if (!savedHandle) return;
    try {
      await Share.share({
        message: `Find your next dish with me on Hungry.\n${inviteProfileUrl(savedHandle)}`,
      });
    } catch (error) {
      reportError(error, { screen: "EditProfile", action: "share_invite" });
      setFeedback({ text: "Couldn't open sharing. Try again.", warning: true });
    }
  };

  if (loadingFailed) {
    return (
      <View style={{ gap: spacing[2] }}>
        <AppText tone="secondary">Couldn&apos;t load your handle.</AppText>
        <Button
          label="Retry"
          variant="secondary"
          onPress={() => setLoadingAttempt((attempt) => attempt + 1)}
        />
      </View>
    );
  }

  if (savedHandle === undefined) {
    return (
      <View accessible accessibilityLabel="Loading your handle" style={{ gap: spacing[2] }}>
        <Skeleton width="40%" height={spacing[4]} />
        <Skeleton height={spacing[12]} borderRadius={componentRadii.input} />
      </View>
    );
  }

  return (
    <View style={{ gap: spacing[2] }}>
      <Input
        label="Public handle"
        placeholder="@your_name"
        value={value}
        onChangeText={(text) => {
          setDraft(text);
          setFeedback(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={25}
        helperText="Use 3 to 24 letters, numbers or underscores. Change it once every 30 days."
      />
      {feedback ? (
        <View accessibilityLiveRegion="polite" accessible>
          <AppText style={feedback.warning ? { color: palette.errorText } : undefined}>
            {feedback.text}
          </AppText>
        </View>
      ) : null}
      {nextHandle !== (savedHandle ?? "") ? (
        <Button
          label="Save handle"
          variant="secondary"
          onPress={() => void save()}
          disabled={saving || !isValidProfileHandle(nextHandle)}
        />
      ) : null}
      {savedHandle ? (
        <Button label="Share invite" variant="secondary" onPress={() => void share()} />
      ) : null}
    </View>
  );
}
