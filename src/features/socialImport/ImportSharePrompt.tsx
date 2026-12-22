import { useRef, useState } from "react";
import { ScrollView, View } from "react-native";

import { AppText, Button } from "@/components/ui";
import { DismissibleSheet } from "@/components/ui/DismissibleSheet";
import { reportError } from "@/lib/monitoring/reportError";
import { useHungryTheme } from "@/theme";

import type { SocialImportRecord } from "./types";
import { useSocialImport } from "./useSocialImport";

export function sharedSourceLabel(sourceUrl: string | null): string {
  if (!sourceUrl) return "Shared note";
  try {
    return new URL(sourceUrl).hostname.replace(/^www\./, "");
  } catch {
    return "Shared link";
  }
}

interface Props {
  onReview: (localId: string, find: boolean) => void;
  onOpenStall: (venueId: string) => void;
  onOpenDish: (dishId: string) => void;
}

export function ImportSharePrompt(props: Props) {
  const { enabled, promptRecords, unclaimedCount, claim, dismissClaim, dismissPrompt } =
    useSocialImport();
  return (
    <ImportSharePromptSheet
      {...props}
      enabled={enabled}
      promptRecords={promptRecords}
      unclaimedCount={unclaimedCount}
      claim={claim}
      dismissClaim={dismissClaim}
      dismissPrompt={dismissPrompt}
    />
  );
}

type SheetProps = Props &
  Pick<
    ReturnType<typeof useSocialImport>,
    "enabled" | "promptRecords" | "unclaimedCount" | "claim" | "dismissClaim" | "dismissPrompt"
  >;

export function ImportSharePromptSheet({
  enabled,
  promptRecords,
  unclaimedCount,
  claim,
  dismissClaim,
  dismissPrompt,
  onReview,
  onOpenStall,
  onOpenDish,
}: SheetProps) {
  const { spacing } = useHungryTheme();
  const [working, setWorking] = useState(false);
  const [closing, setClosing] = useState(false);
  const [failed, setFailed] = useState(false);
  const workingRef = useRef(false);
  const afterClose = useRef<(() => void) | null>(null);
  const claimFirst = unclaimedCount > 0;
  const visible = enabled && !closing && (claimFirst || promptRecords.length > 0);

  const run = async (operation: () => Promise<void>, onComplete?: () => void) => {
    if (workingRef.current) return;
    workingRef.current = true;
    setWorking(true);
    setFailed(false);
    try {
      await operation();
      onComplete?.();
    } catch {
      setFailed(true);
      reportError(new Error("Could not update the shared posts prompt"), {
        screen: "ImportSharePrompt",
        action: "update_prompt",
      });
    } finally {
      workingRef.current = false;
      setWorking(false);
    }
  };

  const close = (action?: () => void) => {
    void run(claimFirst ? dismissClaim : () => dismissPrompt(promptRecords), () => {
      afterClose.current = action ?? null;
      setClosing(true);
    });
  };

  const title = claimFirst ? "Save shared posts?" : "Saved from sharing";

  return (
    <DismissibleSheet
      visible={visible}
      closeLabel={claimFirst ? "Decide later" : "Close saved shares"}
      onClose={() => close()}
      onClosed={() => {
        const action = afterClose.current;
        afterClose.current = null;
        setClosing(false);
        action?.();
      }}
      header={
        <AppText
          accessibilityRole="header"
          variant="h2"
          style={{ paddingHorizontal: spacing[4], paddingVertical: spacing[3] }}
        >
          {title}
        </AppText>
      }
    >
      <ScrollView
        contentContainerStyle={{ gap: spacing[3], paddingHorizontal: spacing[4] }}
        keyboardShouldPersistTaps="handled"
      >
        {claimFirst ? (
          <AppText tone="secondary">
            Save the posts shared on this device to the account you’re using now.
          </AppText>
        ) : (
          promptRecords.map((record) => (
            <PromptRow
              key={record.localId}
              record={record}
              disabled={working}
              onReview={() => close(() => onReview(record.localId, !record.pending))}
              onOpenStall={(id) => close(() => onOpenStall(id))}
              onOpenDish={(id) => close(() => onOpenDish(id))}
            />
          ))
        )}
        {failed ? (
          <AppText accessibilityRole="alert">Couldn’t update shared posts. Try again.</AppText>
        ) : null}
        {claimFirst ? (
          <>
            <Button
              label="Save to this account"
              loading={working}
              onPress={() => void run(claim)}
            />
            <Button label="Later" variant="ghost" disabled={working} onPress={() => close()} />
          </>
        ) : (
          <Button label="Done" variant="secondary" disabled={working} onPress={() => close()} />
        )}
      </ScrollView>
    </DismissibleSheet>
  );
}

function PromptRow({
  record,
  disabled,
  onReview,
  onOpenStall,
  onOpenDish,
}: {
  record: SocialImportRecord;
  disabled: boolean;
  onReview: () => void;
  onOpenStall: (id: string) => void;
  onOpenDish: (id: string) => void;
}) {
  const { spacing } = useHungryTheme();
  const { venueId, venueName, dishId, dishName } = record;
  return (
    <View style={{ gap: spacing[2] }}>
      <AppText variant="bodyBold">
        {record.unsupported ? "Unsupported share" : sharedSourceLabel(record.sourceUrl)}
      </AppText>
      {record.note ? (
        <AppText tone="secondary" variant="bodySmall" numberOfLines={2}>
          {record.note}
        </AppText>
      ) : null}
      {record.pending ? (
        <AppText tone="secondary" variant="bodySmall">
          {record.unsupported
            ? "Share a public HTTPS link or plain text to try again."
            : "Saved on this device"}
        </AppText>
      ) : null}
      {venueId && venueName ? (
        <Button
          label={venueName}
          variant="secondary"
          disabled={disabled}
          accessibilityHint="Opens the saved stall"
          onPress={() => onOpenStall(venueId)}
        />
      ) : null}
      {dishId && dishName ? (
        <Button
          label={dishName}
          variant="secondary"
          disabled={disabled}
          accessibilityHint="Opens the saved dish"
          onPress={() => onOpenDish(dishId)}
        />
      ) : null}
      {!venueName && !dishName ? (
        <Button
          label={record.pending ? "Review saved post" : "Find a place"}
          variant="secondary"
          disabled={disabled}
          onPress={onReview}
        />
      ) : null}
    </View>
  );
}
