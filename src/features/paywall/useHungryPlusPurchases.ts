import { useCallback, useEffect, useRef, useState } from "react";
import Purchases, {
  CustomerInfo,
  INTRO_ELIGIBILITY_STATUS,
  PURCHASES_ERROR_CODE,
  PurchasesError,
  PurchasesPackage,
} from "react-native-purchases";

import { reportError } from "@/lib/monitoring/reportError";
import {
  DEFAULT_HUNGRY_PLUS_PLANS,
  findPlanIdForProduct,
  HUNGRY_PLUS_ENTITLEMENT_ID,
  HUNGRY_PLUS_STORE_COPY,
  HungryPlusPlan,
  mapRevenueCatPackages,
  PlanId,
} from "./hungryPlusCatalog";
import { isRevenueCatConfigured } from "./revenueCat";

export interface PurchaseOutcome {
  success: boolean;
  cancelled?: boolean;
  /** The store accepted the purchase but is waiting for approval (Ask to Buy, pending payment). */
  pending?: boolean;
  /** Another purchase or restore was already running, so nothing was started. */
  ignored?: boolean;
  errorMessage?: string;
}

export type RestoreOutcome =
  | { status: "restored"; planId: PlanId | null }
  | { status: "none" }
  | { status: "error"; errorMessage: string }
  | { status: "ignored" };

export interface UseHungryPlusPurchasesResult {
  plans: HungryPlusPlan[];
  isLoadingOfferings: boolean;
  /** True when live store packages loaded and a purchase can start. */
  isStoreReady: boolean;
  isPurchasing: boolean;
  isRestoring: boolean;
  hasHungryPlus: boolean;
  errorMessage: string | null;
  purchasePlan: (planId: PlanId) => Promise<PurchaseOutcome>;
  restorePurchases: () => Promise<RestoreOutcome>;
  manageSubscription: () => Promise<void>;
}

function activeEntitlement(info: CustomerInfo) {
  return info.entitlements.active[HUNGRY_PLUS_ENTITLEMENT_ID] ?? null;
}

function isPurchasesError(err: unknown): err is PurchasesError {
  return typeof err === "object" && err !== null && "code" in err;
}

/**
 * Wraps RevenueCat (react-native-purchases) offerings, purchase and restore for Hungry+.
 *
 * - Never calls RevenueCat when it is not configured (web, Expo Go, no key) or when `enabled` is
 *   false (the beta paywall, which sells nothing).
 * - Only one purchase or restore runs at a time, guarded by a ref so a double tap cannot start two.
 * - People see friendly messages; raw store errors go to reportError.
 */
export function useHungryPlusPurchases(
  options: { enabled?: boolean } = {},
): UseHungryPlusPurchasesResult {
  const enabled = options.enabled ?? true;
  const storeConfigured = enabled && isRevenueCatConfigured();

  const [plans, setPlans] = useState<HungryPlusPlan[]>([...DEFAULT_HUNGRY_PLUS_PLANS]);
  const [isLoadingOfferings, setIsLoadingOfferings] = useState(storeConfigured);
  const [isStoreReady, setIsStoreReady] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [hasHungryPlus, setHasHungryPlus] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(
    enabled && !storeConfigured ? HUNGRY_PLUS_STORE_COPY.unavailable : null,
  );

  const packagesRef = useRef<Map<string, PurchasesPackage>>(new Map());
  const plansRef = useRef<HungryPlusPlan[]>(plans);
  useEffect(() => {
    plansRef.current = plans;
  }, [plans]);
  // Set synchronously before any await, so a second tap in the same frame is ignored.
  const busyRef = useRef(false);

  useEffect(() => {
    if (!storeConfigured) return;
    let mounted = true;

    async function load(): Promise<void> {
      try {
        const [offerings, customerInfo] = await Promise.all([
          Purchases.getOfferings(),
          Purchases.getCustomerInfo(),
        ]);
        if (!mounted) return;

        setHasHungryPlus(Boolean(activeEntitlement(customerInfo)));

        const available = offerings.current?.availablePackages ?? [];
        if (available.length === 0) {
          setErrorMessage(HUNGRY_PLUS_STORE_COPY.loadFailed);
          return;
        }
        packagesRef.current = new Map(available.map((pkg) => [pkg.identifier, pkg]));
        let nextPlans = mapRevenueCatPackages(available);

        // Show a trial only to someone the store says can still take it.
        const withIntro = nextPlans.filter((plan) => plan.introOffer && plan.productIdentifier);
        if (withIntro.length > 0) {
          try {
            const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility(
              withIntro.map((plan) => plan.productIdentifier as string),
            );
            nextPlans = nextPlans.map((plan) => ({
              ...plan,
              introEligible:
                Boolean(plan.productIdentifier) &&
                eligibility[plan.productIdentifier as string]?.status ===
                  INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE,
            }));
          } catch (error) {
            // Unknown eligibility: show the full price, never a trial that may not apply.
            reportError(error, { area: "hungry_plus_intro_eligibility" });
          }
        }
        if (!mounted) return;
        setPlans(nextPlans);
        setIsStoreReady(true);
        setErrorMessage(null);
      } catch (error) {
        if (!mounted) return;
        reportError(error, { area: "hungry_plus_offerings" });
        setErrorMessage(HUNGRY_PLUS_STORE_COPY.loadFailed);
      } finally {
        if (mounted) setIsLoadingOfferings(false);
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [storeConfigured]);

  const purchasePlan = useCallback(
    async (planId: PlanId): Promise<PurchaseOutcome> => {
      if (busyRef.current) return { success: false, ignored: true };
      if (!storeConfigured) {
        return { success: false, errorMessage: HUNGRY_PLUS_STORE_COPY.unavailable };
      }
      const selectedPlan = plansRef.current.find((p) => p.id === planId);
      const rcPackage = selectedPlan ? packagesRef.current.get(selectedPlan.rcPackageId) : null;
      if (!rcPackage) {
        return { success: false, errorMessage: HUNGRY_PLUS_STORE_COPY.loadFailed };
      }

      busyRef.current = true;
      setIsPurchasing(true);
      setErrorMessage(null);
      try {
        const { customerInfo } = await Purchases.purchasePackage(rcPackage);
        const active = Boolean(activeEntitlement(customerInfo));
        setHasHungryPlus(active);
        if (!active) {
          // The store took the purchase but the entitlement is not active yet.
          return { success: false, pending: true };
        }
        return { success: true };
      } catch (error) {
        if (isPurchasesError(error)) {
          if (error.userCancelled || error.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
            return { success: false, cancelled: true };
          }
          if (error.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
            return { success: false, pending: true };
          }
        }
        reportError(error, { area: "hungry_plus_purchase", planId });
        return { success: false, errorMessage: HUNGRY_PLUS_STORE_COPY.purchaseFailed };
      } finally {
        busyRef.current = false;
        setIsPurchasing(false);
      }
    },
    [storeConfigured],
  );

  const restorePurchases = useCallback(async (): Promise<RestoreOutcome> => {
    if (busyRef.current) return { status: "ignored" };
    if (!storeConfigured) {
      return { status: "error", errorMessage: HUNGRY_PLUS_STORE_COPY.unavailable };
    }
    busyRef.current = true;
    setIsRestoring(true);
    setErrorMessage(null);
    try {
      const customerInfo = await Purchases.restorePurchases();
      const entitlement = activeEntitlement(customerInfo);
      setHasHungryPlus(Boolean(entitlement));
      if (!entitlement) return { status: "none" };
      return {
        status: "restored",
        planId: findPlanIdForProduct(entitlement.productIdentifier, plansRef.current),
      };
    } catch (error) {
      reportError(error, { area: "hungry_plus_restore" });
      return { status: "error", errorMessage: HUNGRY_PLUS_STORE_COPY.restoreFailed };
    } finally {
      busyRef.current = false;
      setIsRestoring(false);
    }
  }, [storeConfigured]);

  const manageSubscription = useCallback(async () => {
    if (!storeConfigured) return;
    try {
      await Purchases.showManageSubscriptions();
    } catch (error) {
      reportError(error, { area: "hungry_plus_manage_subscription" });
    }
  }, [storeConfigured]);

  return {
    plans,
    isLoadingOfferings,
    isStoreReady,
    isPurchasing,
    isRestoring,
    hasHungryPlus,
    errorMessage,
    purchasePlan,
    restorePurchases,
    manageSubscription,
  };
}
