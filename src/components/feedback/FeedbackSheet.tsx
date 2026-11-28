import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";

import { AppText, Button, CelebrationBurst, Chip, DismissibleSheet, Input } from "@/components/ui";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_PLACEHOLDERS,
  sendFeedback,
  type FeedbackCategory,
} from "@/features/feedback/feedback";
import { successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { createClientReviewId } from "@/features/review/reviewDraft";
import { useHungryTheme } from "@/theme";

type Props = { visible: boolean; onClose: () => void };

/** Settings > Send feedback: pick what it is about, write a few lines, send. */
export function FeedbackSheet({ visible, onClose }: Props) {
  const { spacing } = useHungryTheme();
  const [category, setCategory] = useState<FeedbackCategory>("idea");
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const request = useRef<{ id: string; category: FeedbackCategory; message: string } | null>(null);

  const close = () => {
    if (pending.current) return;
    onClose();
    request.current = null;
    setCategory("idea");
    setMessage("");
    setNotice(null);
    setSent(false);
  };

  const submit = async () => {
    if (pending.current) return;
    const text = message.trim();
    if (!text) return;
    if (request.current?.category !== category || request.current.message !== text) {
      request.current = { id: createClientReviewId(), category, message: text };
    }
    pending.current = true;
    setSending(true);
    setNotice(null);
    try {
      const result = await sendFeedback(request.current.id, category, text);
      if (result.status === "sent") {
        successHaptic();
        setSent(true);
      } else if (result.status === "too_many") {
        setNotice("That is a lot of feedback for one day. Please try again tomorrow.");
      }
    } catch (error) {
      reportError(error, { area: "settings_feedback" });
      setNotice("We couldn't confirm your feedback. Please try again.");
    } finally {
      pending.current = false;
      setSending(false);
    }
  };

  return (
    <DismissibleSheet
      visible={visible}
      onClose={close}
      closeLabel="Close feedback"
      maxHeightRatio={0.85}
      header={
        <View style={{ padding: spacing[4] }}>
          <AppText variant="h2">Send feedback</AppText>
        </View>
      }
    >
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ gap: spacing[3], paddingBottom: spacing[3], paddingHorizontal: spacing[4] }}>
          {sent ? (
            <>
              <CelebrationBurst testID="feedback-celebration" />
              <AppText variant="h3" style={{ textAlign: "center" }}>
                Thank you!
              </AppText>
              <AppText tone="secondary" style={{ textAlign: "center" }}>
                We read every note, and it helps us make Hungry better.
              </AppText>
              <Button label="Done" onPress={close} />
            </>
          ) : (
            <>
              <AppText tone="secondary">How can we improve your experience?</AppText>
              {/* Two by two, so every choice is whole and none is cut off or left on its own row. */}
              <View style={{ gap: spacing[2] }}>
                {[FEEDBACK_CATEGORIES.slice(0, 2), FEEDBACK_CATEGORIES.slice(2)].map(
                  (row, index) => (
                    <View key={index} style={{ flexDirection: "row", gap: spacing[2] }}>
                      {row.map((entry) => (
                        <Chip
                          key={entry.id}
                          label={entry.label}
                          selected={entry.id === category}
                          onPress={() => {
                            if (!sending) setCategory(entry.id);
                          }}
                          style={{ flex: 1 }}
                        />
                      ))}
                    </View>
                  ),
                )}
              </View>
              <Input
                accessibilityLabel="Your feedback"
                placeholder={FEEDBACK_PLACEHOLDERS[category]}
                value={message}
                onChangeText={setMessage}
                editable={!sending}
                multiline
                maxLength={FEEDBACK_MAX_LENGTH}
                style={{ minHeight: 110, textAlignVertical: "top" }}
                errorText={notice ?? undefined}
                error={Boolean(notice)}
              />
              <Button
                label="Send"
                disabled={sending || message.trim().length === 0}
                onPress={() => void submit()}
              />
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </DismissibleSheet>
  );
}
