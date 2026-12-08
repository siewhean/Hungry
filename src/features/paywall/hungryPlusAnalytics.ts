import { PlanId } from "./hungryPlusCatalog";

export interface AnalyticsClient {
  capture: (event: string, properties?: Record<string, string | number | boolean>) => void;
}

export interface PaywallAnalyticsContext {
  source: string;
  costumeSlug?: string;
}

export function createPaywallAnalytics(client?: AnalyticsClient | null) {
  const send = (event: string, props?: Record<string, string | number | boolean>): void => {
    client?.capture(event, props);
  };

  return {
    trackViewed(ctx: PaywallAnalyticsContext): void {
      send("paywall_viewed", {
        source: ctx.source,
        costume_slug: ctx.costumeSlug ?? "base",
      });
    },
    trackSectionScrolled(sectionId: string, source: string): void {
      send("paywall_section_scrolled", {
        section_id: sectionId,
        source,
      });
    },
    trackMascotTapped(costumeSlug: string): void {
      send("paywall_mascot_tapped", {
        costume_slug: costumeSlug,
      });
    },
    trackPlanSelected(planId: PlanId, priceString: string): void {
      send("paywall_plan_selected", {
        plan_id: planId,
        price_string: priceString,
      });
    },
    trackPurchaseStarted(planId: PlanId, source: string): void {
      send("paywall_purchase_started", {
        plan_id: planId,
        source,
      });
    },
    trackPurchaseSucceeded(planId: PlanId, source: string): void {
      send("paywall_purchase_succeeded", {
        plan_id: planId,
        source,
      });
    },
    trackPurchaseFailed(planId: PlanId, reason: string, cancelled: boolean): void {
      send("paywall_purchase_failed", {
        plan_id: planId,
        reason,
        user_cancelled: cancelled,
      });
    },
    trackRestored(hasActiveEntitlement: boolean): void {
      send("paywall_restored", {
        has_active_entitlement: hasActiveEntitlement,
      });
    },
    trackDismissed(source: string): void {
      send("paywall_dismissed", { source });
    },
  };
}
