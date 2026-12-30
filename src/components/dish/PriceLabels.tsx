import { View } from "react-native";

import {
  formatPriceWithBasis,
  halalStatusCopy,
  priceBasisCopy,
} from "@/features/detail/priceBasis";
import { useHungryTheme } from "@/theme";
import type { DishDetail, HalalStatus, PriceBasis } from "@/types/domain";
import { AppSymbol, AppText, Badge, type AppSymbolName } from "../ui";

const PRICE_SYMBOL: Record<PriceBasis, AppSymbolName> = {
  counter: "priceCounter",
  menu: "priceMenu",
  delivery: "priceDelivery",
};

interface PriceBasisTagProps {
  basis: PriceBasis | undefined;
  /** "short" on cards and menus ("Counter"), "long" on the dish page ("Counter price"). */
  form?: "short" | "long";
}

/**
 * Where a price came from, next to the price: menu (grey) or delivery app (amber, usually higher).
 * Renders nothing for a counter price (the true one) or when the source is unknown.
 */
export function PriceBasisTag({ basis, form = "short" }: PriceBasisTagProps) {
  if (!basis || basis === "counter") return null;
  const copy = priceBasisCopy(basis);
  return (
    <Badge
      testID={`price-basis-${basis}`}
      label={form === "short" ? copy.short : copy.long}
      accessibilityLabel={copy.accessibilityLabel}
      tone={basis === "delivery" ? "warning" : "neutral"}
      icon={(color) => <AppSymbol name={PRICE_SYMBOL[basis]} size={12} color={color} />}
    />
  );
}
/**
 * Dish page only (owner rule): halal (green with the halal mark), not halal (grey) or not
 * confirmed (amber with a dashed outline, so unknown never looks like "no").
 */
export function HalalStatusTag({ status }: { status: HalalStatus }) {
  const copy = halalStatusCopy(status);
  return (
    <Badge
      testID={`halal-status-${status}`}
      label={copy.tag}
      accessibilityLabel={copy.tag}
      tone={status === "yes" ? "success" : status === "no" ? "neutral" : "warning"}
      unconfirmed={status === "unknown"}
      icon={(color) => (
        <AppSymbol
          name={status === "yes" ? "halal" : status === "no" ? "notHalal" : "halalUnknown"}
          size={status === "yes" ? 18 : 14}
          color={color}
        />
      )}
    />
  );
}

interface PriceWithBasisProps {
  dish: Pick<DishDetail, "price" | "priceRange" | "priceBasis">;
  /** Colour of a counter or menu price; a delivery price is always amber. */
  color?: string;
  testID?: string;
}

/**
 * A card or menu price with its source tag: "S$5.50 [Counter]", "~S$6.80 [Delivery]". No halal
 * here: halal shows on the dish page only.
 */
export function PriceWithBasis({ dish, color, testID }: PriceWithBasisProps) {
  const { palette, spacing } = useHungryTheme();
  const shown = formatPriceWithBasis(dish, "short");
  return (
    <View
      testID={testID}
      style={{ alignItems: "center", flexDirection: "row", flexWrap: "wrap", gap: spacing[1.5] }}
    >
      <AppText
        variant="price"
        style={{
          color: shown.estimated ? palette.warningText : (color ?? palette.text),
        }}
      >
        {shown.text}
      </AppText>
      {shown.listed ? <PriceBasisTag basis={dish.priceBasis} /> : null}
    </View>
  );
}
