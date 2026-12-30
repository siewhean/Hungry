import { useEffect, useState } from "react";
import { useNavigation, usePreventRemove } from "@react-navigation/native";

import { confirmAction } from "@/lib/runtime/confirmAction";

/** Asks before an edited form is left. Call the returned function once it is saved, to close it. */
export function useDraftGuard(isDirty: boolean): () => void {
  const navigation = useNavigation();
  const [isDone, setIsDone] = useState(false);
  usePreventRemove(isDirty && !isDone, ({ data }) => {
    confirmAction({
      title: "Discard changes?",
      message: "What you changed here won't be saved.",
      confirmLabel: "Discard",
      destructive: true,
      onConfirm: () => navigation.dispatch(data.action),
    });
  });
  // In an effect, so the guard above is already off when the page closes.
  useEffect(() => {
    if (isDone) navigation.goBack();
  }, [isDone, navigation]);
  return () => setIsDone(true);
}
