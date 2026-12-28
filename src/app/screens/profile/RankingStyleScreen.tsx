import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";

import type { RootStackParamList } from "@/app/navigation/navigationTypes";
import { RankingTitle } from "@/components/foodRanking/RankingTitle";
import { ScoreBars } from "@/components/foodRanking/ScoreBars";
import { TagChipsInput } from "@/components/merchant/TagChipsInput";
import {
  AppSymbol,
  type AppSymbolName,
  AppText,
  Button,
  CircularGlassButton,
  EmptyState,
  FormSwitchRow,
  Input,
  Medal,
  Skeleton,
} from "@/components/ui";
import {
  MAX_STYLE_LABELS,
  MAX_STYLE_LABEL_LENGTH,
  MAX_STYLE_NAME_LENGTH,
} from "@/features/foodRanking/foodRanking";
import { useDraftGuard } from "@/features/foodRanking/useDraftGuard";
import { refreshFoodRankings, useFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { selectHaptic, successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import { confirmAction } from "@/lib/runtime/confirmAction";
import { foodRankingErrorMessage } from "@/lib/services/foodRankingUnavailable";
import { getHungryService } from "@/lib/services/serviceProvider";
import type { FoodRankingMethod } from "@/lib/services/types";
import { useProfileStore } from "@/store/useProfileStore";
import { useUIStore } from "@/store/useUIStore";
import { useHungryTheme } from "@/theme";
import { ProfileScreenShell } from "./ProfileScreenShell";

type Props = NativeStackScreenProps<RootStackParamList, "RankingStyle">;

const METHODS: readonly {
  id: FoodRankingMethod;
  title: string;
  body: string;
  icon: AppSymbolName;
}[] = [
  { id: "order", title: "Put them in order", body: "You place each dish by hand", icon: "sort" },
  {
    id: "score",
    title: "Score them",
    body: "Hungry puts the highest score first",
    icon: "analytics",
  },
  { id: "groups", title: "Sort into groups", body: "Name your own groups", icon: "folder" },
];

const LABEL_IDEAS: Record<"score" | "groups", readonly string[]> = {
  score: ["Heat", "Flavour", "Value", "Portion", "Queue"],
  groups: ["Cheap eats", "Date night", "Supper", "With family"],
};

interface StyleDraft {
  name: string;
  method: FoodRankingMethod;
  labels: string[];
  isDefault: boolean;
}

const NEW_STYLE: StyleDraft = { name: "", method: "score", labels: [], isDefault: false };

/** Make or change one of your own ranking styles; it then shows as a view on all your foods. */
export function RankingStyleScreen({ navigation, route }: Props) {
  // Kept once a new style is made, so trying the rest again never makes it twice.
  const [styleId, setStyleId] = useState(route.params?.styleId);
  const { componentRadii, palette, radii, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const showToast = useUIStore((state) => state.showToast);
  const portfolio = useFoodRankings(viewerId);
  const [saved, setSaved] = useState<StyleDraft | undefined>(styleId ? undefined : NEW_STYLE);
  const [draft, setDraft] = useState<StyleDraft>(NEW_STYLE);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [busy, setBusy] = useState<"save" | "delete">();
  const busyRef = useRef(false);
  const style = portfolio.data?.styles.find((option) => option.id === styleId);
  const defaultView = portfolio.data?.defaultView;

  // The saved style fills the form once; a later refresh never undoes what is being typed.
  useEffect(() => {
    if (saved || !style) return;
    const { name, method, labels } = style;
    const value = { name, method, labels, isDefault: defaultView === style.id };
    setSaved(value);
    setDraft(value);
  }, [defaultView, saved, style]);

  const change = (next: Partial<StyleDraft>) => setDraft((current) => ({ ...current, ...next }));
  const isDirty = Boolean(saved) && JSON.stringify(draft) !== JSON.stringify(saved);
  const close = useDraftGuard(isDirty);
  const isNameTaken = (portfolio.data?.styles ?? []).some(
    (option) =>
      option.id !== styleId && option.name.trim().toLowerCase() === draft.name.trim().toLowerCase(),
  );
  const isReady =
    draft.name.trim().length > 0 &&
    !isNameTaken &&
    (draft.method === "order" || draft.labels.length > 0);

  const run = async (kind: "save" | "delete", action: () => Promise<string>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    try {
      const message = await action();
      successHaptic();
      showToast({ message, tone: "success" });
      refreshFoodRankings();
      // Something changed while this was saving stays on screen, to be saved as well.
      if (kind === "delete" || JSON.stringify(draftRef.current) === JSON.stringify(draft)) close();
    } catch (error) {
      reportError(error, { screen: "RankingStyle", action: kind });
      showToast({
        message: foodRankingErrorMessage(
          error,
          kind === "save"
            ? "Couldn't save your style. Try again."
            : "Couldn't delete your style. Try again.",
        ),
        tone: "error",
      });
    } finally {
      busyRef.current = false;
      setBusy(undefined);
    }
  };

  const save = () =>
    run("save", async () => {
      const { foodRanking } = getHungryService();
      const result = await foodRanking.saveStyle({
        id: styleId,
        name: draft.name.trim(),
        method: draft.method,
        labels: draft.method === "order" ? [] : draft.labels,
      });
      const wasDefault = saved?.isDefault ?? false;
      setStyleId(result.id);
      setSaved({ ...draft, isDefault: wasDefault });
      if (draft.isDefault !== wasDefault) {
        try {
          await foodRanking.setDefaultView(draft.isDefault ? result.id : "ranking");
        } catch (error) {
          refreshFoodRankings();
          reportError(error, { screen: "RankingStyle", action: "set_default" });
          throw Object.assign(
            new Error("Your style is saved, but not what visitors see first. Try again."),
            { code: "22023" },
          );
        }
        setSaved(draft);
      }
      trackAnalyticsEvent("food_ranking_changed", { view: "style", method: draft.method });
      return styleId ? "Your style is saved." : `${result.name} is ready to use.`;
    });

  const remove = () =>
    confirmAction({
      title: "Delete this style?",
      message: "It comes off all your foods. Your medals stay as they are.",
      confirmLabel: "Delete",
      destructive: true,
      onConfirm: () =>
        void run("delete", async () => {
          await getHungryService().foodRanking.deleteStyle(styleId ?? "");
          return "Your style is deleted.";
        }),
    });

  const labelled = draft.method === "order" ? undefined : draft.method;
  const body =
    !saved && portfolio.state === "loading" ? (
      <Skeleton width="100%" height={320} borderRadius={componentRadii.card} />
    ) : !saved ? (
      <EmptyState
        kind="error"
        title="Couldn't load this style"
        body="It may have been deleted, or the connection dropped."
        ctaLabel="Try again"
        onPress={portfolio.refresh}
      />
    ) : (
      <>
        <Input
          label="Name"
          placeholder="Spice level"
          maxLength={MAX_STYLE_NAME_LENGTH}
          value={draft.name}
          onChangeText={(name) => change({ name })}
          error={isNameTaken}
          errorText={isNameTaken ? "You already have a style with this name." : undefined}
          testID="style-name"
        />

        <View style={{ gap: spacing[2] }} accessibilityRole="radiogroup">
          <AppText variant="bodyBold">How it works</AppText>
          {METHODS.filter((method) => !styleId || method.id === draft.method).map((method) => {
            const selected = method.id === draft.method;
            return (
              <Pressable
                key={method.id}
                accessibilityRole="radio"
                accessibilityLabel={method.title}
                accessibilityHint={method.body}
                accessibilityState={{ checked: selected, disabled: Boolean(styleId || busy) }}
                aria-checked={selected}
                disabled={Boolean(styleId || busy)}
                onPress={() => {
                  if (selected) return;
                  selectHaptic();
                  change({ method: method.id, labels: [] });
                }}
                style={{
                  alignItems: "center",
                  backgroundColor: palette.surface,
                  borderColor: selected ? palette.text : palette.border,
                  borderRadius: componentRadii.card,
                  borderWidth: 2,
                  flexDirection: "row",
                  gap: spacing[3],
                  padding: spacing[3],
                }}
                testID={`style-method-${method.id}`}
              >
                <AppSymbol name={method.icon} size={22} color={palette.orangeText} />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyBold">{method.title}</AppText>
                  <AppText variant="bodySmall" tone="secondary">
                    {method.body}
                  </AppText>
                </View>
                <View
                  style={{
                    borderColor: selected ? palette.orangeText : palette.textMuted,
                    borderRadius: radii.pill,
                    borderWidth: selected ? 7 : 2,
                    height: 22,
                    width: 22,
                  }}
                />
              </Pressable>
            );
          })}
        </View>

        {labelled ? (
          <View style={{ gap: spacing[2] }}>
            <AppText variant="bodyBold">
              {labelled === "score" ? "What you score" : "Your groups"}
            </AppText>
            <TagChipsInput
              tags={draft.labels}
              onChange={(labels) => {
                if (labels.length > MAX_STYLE_LABELS) {
                  showToast({ message: `You can have up to ${MAX_STYLE_LABELS}.`, tone: "error" });
                }
                change({ labels: labels.slice(0, MAX_STYLE_LABELS) });
              }}
              maxLength={MAX_STYLE_LABEL_LENGTH}
              placeholder={labelled === "score" ? "Add something to score" : "Add a group"}
              suggestionsTitle="Ideas"
              suggestions={LABEL_IDEAS[labelled]}
            />
          </View>
        ) : null}

        {labelled === "score" && draft.labels.length > 0 ? (
          <View style={{ gap: spacing[2] }}>
            <AppText variant="bodyBold">How it will look</AppText>
            <View
              accessible
              accessibilityLabel={`Each dish shows its score for ${draft.labels.join(", ")}`}
              style={{
                alignItems: "center",
                backgroundColor: palette.surface,
                borderColor: palette.border,
                borderRadius: componentRadii.card,
                borderWidth: 1,
                flexDirection: "row",
                gap: spacing[3],
                padding: spacing[3],
              }}
              testID="style-preview"
            >
              <Medal place={1} size={48} />
              <View style={{ flex: 1 }}>
                <AppText variant="bodyBold">Your top dish</AppText>
                <ScoreBars
                  labels={draft.labels}
                  scores={draft.labels.map((_, index) => 5 - (index % 3))}
                />
              </View>
            </View>
          </View>
        ) : null}

        <FormSwitchRow
          label="Use as my default"
          description="Shown first on all your foods"
          value={draft.isDefault}
          onValueChange={(isDefault) => change({ isDefault })}
        />

        <Button
          label={styleId ? "Save style" : "Create style"}
          disabled={!isReady || !isDirty}
          loading={busy === "save"}
          onPress={() => void save()}
          testID="style-save"
        />
        {styleId ? (
          <Button
            label="Delete style"
            variant="ghost"
            loading={busy === "delete"}
            onPress={remove}
            testID="style-delete"
          />
        ) : null}
      </>
    );

  const title = styleId ? "Edit ranking style" : "New ranking style";
  return (
    <ProfileScreenShell
      title={title}
      titleNode={<RankingTitle isSelf={false} subject={title} />}
      testID="ranking-style-screen"
      keyboardAvoiding
      headerLeft={
        <CircularGlassButton
          icon="close"
          accessibilityLabel="Close"
          onPress={() => navigation.goBack()}
          testID="ranking-style-close"
        />
      }
      headerRight={<View style={{ width: 44 }} />}
    >
      {body}
    </ProfileScreenShell>
  );
}
