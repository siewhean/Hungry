import { useCallback, useEffect, useRef, useState } from "react";
import Purchases, { CustomerInfo, PurchasesError, PurchasesPackage } from "react-native-purchases";
import {
  DEFAULT_HUNGRY_PLUS_PLANS,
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

export interface UseHungryPlusPurchasesResult {
  plans: HungryPlusPlan[];
  isLoadingOfferings: boolean;
  isPurchasing: boolean;
  isRestoring: boolean;
  hasHungryPlus: boolean;
  errorMessage: string | null;
  purchasePlan: (planId: PlanId) => Promise<PurchaseOutcome>;
  restorePurchases: () => Promise<boolean>;
}

function hasActiveEntitlement(info: CustomerInfo): boolean {
  return Boolean(info.entitlements.active[HUNGRY_PLUS_ENTITLEMENT_ID]);
}

function isPurchasesError(err: unknown): err is PurchasesError {
  return typeof err === "object" && err !== null && "userCancelled" in err;
}

/**
 * Wraps RevenueCat (react-native-purchases) offerings, purchase execution,
 * and restore flow for Hungry Plus. Gracefully falls back to SGD catalog display
 * when offerings are loading or running in local dev without StoreKit config.
 */
export function useHungryPlusPurchases(): UseHungryPlusPurchasesResult {
  const [plans, setPlans] = useState<HungryPlusPlan[]>([...DEFAULT_HUNGRY_PLUS_PLANS]);
  const [isLoadingOfferings, setIsLoadingOfferings] = useState(true);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [hasHungryPlus, setHasHungryPlus] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const packagesRef = useRef<Map<string, PurchasesPackage>>(new Map());

  useEffect(() => {
    let mounted = true;

    async function load(): Promise<void> {
      try {
        const [offerings, customerInfo] = await Promise.all([
          Purchases.getOfferings(),
          Purchases.getCustomerInfo(),
        ]);

        if (!mounted) return;

        setHasHungryPlus(hasActiveEntitlement(customerInfo));

        const available = offerings.current?.availablePackages ?? [];
        if (available.length > 0) {
          packagesRef.current = new Map(available.map((pkg) => [pkg.identifier, pkg]));
          setPlans(mapRevenueCatPackages(available));
        }
      } catch (err) {
        if (!mounted) return;
        const message = err instanceof Error ? err.message : "Unable to load store plans.";
        setErrorMessage(message);
      } finally {
        if (mounted) {
          setIsLoadingOfferings(false);
        }
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const purchasePlan = useCallback(
    async (planId: PlanId): Promise<PurchaseOutcome> => {
      const selectedPlan = plans.find((p) => p.id === planId);
      if (!selectedPlan) {
        return { success: false, errorMessage: "Selected plan is unavailable." };
      }

      const rcPackage = packagesRef.current.get(selectedPlan.rcPackageId);
      if (!rcPackage) {
        return {
          success: false,
          errorMessage:
            "Store package not configured yet. Verify RevenueCat offerings in App Store Connect / Play Console.",
        };
      }

      setIsPurchasing(true);
      setErrorMessage(null);
      try {
        const { customerInfo } = await Purchases.purchasePackage(rcPackage);
        const active = hasActiveEntitlement(customerInfo);
        setHasHungryPlus(active);
        return { success: active };
      } catch (err) {
        if (isPurchasesError(err) && err.userCancelled) {
          return { success: false, cancelled: true };
        }
        const message = err instanceof Error ? err.message : "Purchase failed. Please try again.";
        setErrorMessage(message);
        return { success: false, errorMessage: message };
      } finally {
        setIsPurchasing(false);
      }
    },
    [plans],
  );

  const restorePurchases = useCallback(async (): Promise<boolean> => {
    setIsRestoring(true);
    setErrorMessage(null);
    try {
      const customerInfo = await Purchases.restorePurchases();
      const active = hasActiveEntitlement(customerInfo);
      setHasHungryPlus(active);
      return active;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not restore purchases.";
      setErrorMessage(message);
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, []);

  return {
    plans,
    isLoadingOfferings,
    isPurchasing,
    isRestoring,
    hasHungryPlus,
    errorMessage,
    purchasePlan,
    restorePurchases,
  };
}
