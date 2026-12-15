import { useCallback, useEffect, useRef, useState } from "react";
import Purchases, { CustomerInfo, PurchasesError, PurchasesPackage } from "react-native-purchases";
import {
  HUNGRY_PLUS_ENTITLEMENT_ID,
  HungryPlusPlan,
  mapRevenueCatPackages,
  PlanId,
} from "./hungryPlusCatalog";

export interface PurchaseOutcome {
  success: boolean;
  cancelled?: boolean;
  errorMessage?: string;
}

function hasActiveEntitlement(info: CustomerInfo): boolean {
  return Boolean(info.entitlements.active[HUNGRY_PLUS_ENTITLEMENT_ID]);
}

function isPurchasesError(err: unknown): err is PurchasesError {
  return typeof err === "object" && err !== null && "userCancelled" in err;
}

export type RestoreOutcome = "restored" | "not_found" | "failed";

export function useHungryPlusPurchases(checkoutEnabled: boolean) {
  const [plans, setPlans] = useState<HungryPlusPlan[]>([]);
  const [isLoadingOfferings, setIsLoadingOfferings] = useState(checkoutEnabled);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [hasHungryPlus, setHasHungryPlus] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const packagesRef = useRef<Map<string, PurchasesPackage>>(new Map());
  const transactionInProgress = useRef(false);

  useEffect(() => {
    if (!checkoutEnabled) return;
    let mounted = true;
    packagesRef.current.clear();
    setIsLoadingOfferings(true);

    async function load(): Promise<void> {
      try {
        if (!(await Purchases.isConfigured())) return;
        const [offerings, customerInfo] = await Promise.all([
          Purchases.getOfferings(),
          Purchases.getCustomerInfo(),
        ]);
        if (!mounted) return;

        const available = offerings.current?.availablePackages ?? [];
        packagesRef.current = new Map(available.map((pkg) => [pkg.identifier, pkg]));
        setPlans(mapRevenueCatPackages(available));
        setHasHungryPlus(hasActiveEntitlement(customerInfo));
      } catch {
        if (mounted) setPlans([]);
      } finally {
        if (mounted) setIsLoadingOfferings(false);
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [checkoutEnabled, loadAttempt]);

  const purchasePlan = useCallback(
    async (planId: PlanId): Promise<PurchaseOutcome> => {
      if (transactionInProgress.current) return { success: false, cancelled: true };
      const selectedPlan = plans.find((plan) => plan.id === planId);
      const storePackage = selectedPlan && packagesRef.current.get(selectedPlan.rcPackageId);
      if (!checkoutEnabled || isLoadingOfferings || hasHungryPlus || !storePackage) {
        return { success: false, errorMessage: "This plan is currently unavailable." };
      }

      transactionInProgress.current = true;
      setIsPurchasing(true);
      try {
        const { customerInfo } = await Purchases.purchasePackage(storePackage);
        const active = hasActiveEntitlement(customerInfo);
        setHasHungryPlus(active);
        return active
          ? { success: true }
          : {
              success: false,
              errorMessage: "Your purchase has not been confirmed. Check your store account before trying again.",
            };
      } catch (error) {
        if (isPurchasesError(error) && error.userCancelled) {
          return { success: false, cancelled: true };
        }
        return { success: false, errorMessage: "Purchase could not be completed. Please try again." };
      } finally {
        transactionInProgress.current = false;
        setIsPurchasing(false);
      }
    },
    [checkoutEnabled, hasHungryPlus, isLoadingOfferings, plans],
  );

  const restorePurchases = useCallback(async (): Promise<RestoreOutcome> => {
    if (!checkoutEnabled || transactionInProgress.current) return "failed";
    transactionInProgress.current = true;
    setIsRestoring(true);
    try {
      if (!(await Purchases.isConfigured())) return "failed";
      const customerInfo = await Purchases.restorePurchases();
      const active = hasActiveEntitlement(customerInfo);
      setHasHungryPlus(active);
      return active ? "restored" : "not_found";
    } catch {
      return "failed";
    } finally {
      transactionInProgress.current = false;
      setIsRestoring(false);
    }
  }, [checkoutEnabled]);

  return {
    plans,
    isLoadingOfferings,
    isPurchasing,
    isRestoring,
    hasHungryPlus,
    retryOfferings: () => {
      if (checkoutEnabled) setLoadAttempt((attempt) => attempt + 1);
    },
    purchasePlan,
    restorePurchases,
  };
}
