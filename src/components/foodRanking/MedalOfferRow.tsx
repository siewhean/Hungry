import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/ui";
import { Medal, medalName, type MedalPlace } from "@/components/ui/Medal";
import { foodWords } from "@/features/foodRanking/foodRanking";
import {
  loadMedalOffer,
  ordinal,
  rankingWithMedal,
  type MedalOffer,
} from "@/features/foodRanking/medalOffer";
import { refreshFoodRankings } from "@/features/foodRanking/useFoodRankings";
import { trackAnalyticsEvent } from "@/lib/analytics";
import { selectHaptic, successHaptic } from "@/lib/haptics";
import { reportError } from "@/lib/monitoring/reportError";
import {
  FoodRankingUnavailableError,
  foodRankingErrorMessage,
} from "@/lib/services/foodRankingUnavailable";
import { getHungryService } from "@/lib/services/serviceProvider";
import { useProfileStore } from "@/store/useProfileStore";
import { useHungryTheme } from "@/theme";

const PLACES: readonly MedalPlace[] = [1, 2, 3];

export type MedalOfferStatus = "none" | "offered" | "given";

type Props = {
  /** The Food Portfolio entry just posted, and its food ("Chicken Rice"). */
  postId: string;
  foodType: string;
  /** A better medal is still free: the owner fills their ranking on its own page. */
  onRankFood: (foodType: string) => void;
  /** Told when the offer shows and when a medal is given, so the sheet around it can follow. */
  onStatus: (status: MedalOfferStatus) => void;
};

/**
 * "This is your 3rd chicken rice. Does it earn a medal?" with gold, silver and bronze to tap. It
 * shows nothing until the third dish of a food, or where rankings cannot be read.
 */
export function MedalOfferRow({ postId, foodType, onRankFood, onStatus }: Props) {
  const { componentRadii, palette, spacing } = useHungryTheme();
  const viewerId = useProfileStore((state) => state.profile.id);
  const [offer, setOffer] = useState<MedalOffer | null>(null);
  const [given, setGiven] = useState<MedalPlace | null>(null);
  const [saving, setSaving] = useState<MedalPlace | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const words = foodWords(foodType);

  useEffect(() => {
    let isActive = true;
    loadMedalOffer(viewerId, foodType, postId)
      .then((next) => {
        if (!isActive) return;
        setOffer(next);
        onStatus(next ? "offered" : "none");
      })
      .catch((error: unknown) => {
        // The review is posted either way; the medal can be given from the profile.
        if (error instanceof FoodRankingUnavailableError) return;
        reportError(error, { screen: "MedalOfferRow", action: "load" });
      });
    return () => {
      isActive = false;
    };
  }, [foodType, onStatus, postId, viewerId]);

  if (!offer) return null;

  const give = async (place: MedalPlace) => {
    if (saving || given === place) return;
    selectHaptic();
    const items = rankingWithMedal(offer, postId, place);
    if (!items) {
      onRankFood(foodType);
      return;
    }
    setSaving(place);
    setNote(null);
    try {
      const { announced } = await getHungryService().foodRanking.saveRanking(foodType, items);
      trackAnalyticsEvent("food_ranking_changed", { view: "review_posted", dishes: items.length });
      successHaptic();
      refreshFoodRankings();
      setGiven(place);
      onStatus("given");
      setNote(
        `${medalName(place)} it is.${announced ? " Your followers will hear about it." : ""}`,
      );
    } catch (error) {
      reportError(error, { screen: "MedalOfferRow", action: "save" });
      setNote(foodRankingErrorMessage(error, "Couldn't save the medal. Try again."));
    } finally {
      setSaving(null);
    }
  };

  return (
    <View testID="medal-offer" style={{ gap: spacing[4] }}>
      <AppText tone="secondary" accessibilityLiveRegion="polite" style={{ textAlign: "center" }}>
        {note ?? `This is your ${ordinal(offer.count)} ${words}. Does it earn a medal?`}
      </AppText>
      <View style={{ flexDirection: "row", gap: spacing[2] }}>
        {PLACES.map((place) => {
          const selected = given === place;
          return (
            <Pressable
              key={place}
              accessibilityRole="button"
              accessibilityLabel={`${medalName(place)} medal`}
              accessibilityHint={`Makes it number ${place} in your ${words} ranking`}
              accessibilityState={{ busy: saving === place, disabled: saving !== null, selected }}
              disabled={saving !== null}
              onPress={() => void give(place)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: palette.bgSoft,
                borderColor: selected ? palette.orange : palette.bgSoft,
                borderRadius: componentRadii.card,
                borderWidth: 2,
                flex: 1,
                gap: spacing[1],
                opacity: pressed || (saving !== null && saving !== place) ? 0.6 : 1,
                paddingVertical: spacing[3],
              })}
            >
              <Medal place={place} size={48} />
              <AppText variant="bodySmallBold">{medalName(place)}</AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
