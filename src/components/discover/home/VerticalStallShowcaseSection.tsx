import { useMemo } from "react";
import { View } from "react-native";

import { PriceWithBasis } from "@/components/dish/PriceLabels";
import { SearchResultRow } from "@/components/search/SearchResultRow";
import { AppText, Button } from "@/components/ui";
import { getDiscoverCardImage, getDishImageCandidates } from "@/features/discover/bites";
import type { DiscoverStallShowcaseCard } from "@/features/discover/stallShowcase";
import { getStallRowOpenLabel } from "@/features/discover/homeStalls";
import { ratingPillText } from "@/features/search/browseGrid";
import { useHungryTheme } from "@/theme";

/** Rows on Home before "See all stalls" takes over. */
export const STALL_SHOWCASE_ROW_LIMIT = 6;

/** One row per stall, led by its best dish. It reads the same when no stall has a photo. */
export function VerticalStallShowcaseSection({
  cards,
  areaPhrase,
  onOpenCard,
  onPrefetchCard,
  onSeeAll,
}: {
  cards: DiscoverStallShowcaseCard[];
  areaPhrase: string;
  onOpenCard: (card: DiscoverStallShowcaseCard) => void;
  onPrefetchCard: (card: DiscoverStallShowcaseCard) => void;
  onSeeAll: () => void;
}) {
  const { spacing } = useHungryTheme();
  const visibleCards = useMemo(() => cards.slice(0, STALL_SHOWCASE_ROW_LIMIT), [cards]);

  // Plain rows inside the page scroll: no nested scroller or scroll locking.
  return (
    <View style={{ gap: spacing[3] }}>
      <AppText variant="h2" accessibilityRole="header">
        More {areaPhrase}
      </AppText>
      <View style={{ gap: spacing[2] }}>
        {visibleCards.map((card) => {
          const { heroDish: dish, venue } = card;
          const openLabel = getStallRowOpenLabel(venue);
          const rating = ratingPillText(dish.rating, dish.reviewCount);
          return (
            <SearchResultRow
              key={card.id}
              accessibilityLabel={[
                `${dish.name} at ${venue.name}`,
                dish.price > 0 ? `S$${dish.price.toFixed(2)}` : undefined,
                rating ? `rated ${dish.rating.toFixed(1)}` : undefined,
                openLabel,
              ]
                .filter(Boolean)
                .join(", ")}
              title={dish.name}
              stallName={venue.name}
              detail={openLabel}
              price={dish.price > 0 ? <PriceWithBasis dish={dish} /> : undefined}
              rating={rating}
              // The dish named on the row, never the storefront or another dish.
              imageUrl={getDiscoverCardImage(getDishImageCandidates(dish)).imageUrl || undefined}
              logoUrl={venue.logoUrl}
              onPress={() => onOpenCard(card)}
              onPressIn={() => onPrefetchCard(card)}
            />
          );
        })}
      </View>
      <Button label="See all stalls" variant="secondary" onPress={onSeeAll} />
    </View>
  );
}
