import { useCallback, useEffect, useRef, useState } from "react";
import Purchases, { CustomerInfo, PurchasesError, PurchasesPackage } from "react-native-purchases";
import { reportError } from "@/lib/monitoring/reportError";
import { configureRevenueCat, isRevenueCatConfigured } from "./revenueCat";
import { useHungryPlusStore } from "@/store/useHungryPlusStore";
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

// Configured once at app start (App.tsx) through revenueCat.ts, which skips web, Expo Go and a
// build without a key. Calling it again here is safe: it only configures once.
function ensureRevenueCatConfigured(): boolean {
  return isRevenueCatConfigured() || configureRevenueCat();
}

/** What a diner sees when the store fails: never a raw SDK or developer message. */
export const HUNGRY_PLUS_FRIENDLY_ERRORS = {
  plans: "Hungry+ plans can't load right now. Try again later.",
  unavailable: "Hungry+ isn't available to buy yet.",
  purchase: "The purchase didn't go through. You weren't charged. Try again.",
  restore: "Couldn't check your purchases. Try again.",
} as const;

/**
 * Wraps RevenueCat (react-native-purchases) offerings, purchase execution,
 * and restore flow for Hungry Plus. Syncs entitlement state to useHungryPlusStore
 * and supports clean local beta activation when isBetaMode is active.
 */
export function useHungryPlusPurchases(options?: {
  isBetaMode?: boolean;
}): UseHungryPlusPurchasesResult {
  const isBetaMode = options?.isBetaMode ?? false;
  const [plans, setPlans] = useState<HungryPlusPlan[]>([...DEFAULT_HUNGRY_PLUS_PLANS]);
  const [isLoadingOfferings, setIsLoadingOfferings] = useState(true);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const storedIsMember = useHungryPlusStore((state) => state.isMember);
  const syncRevenueCatEntitlement = useHungryPlusStore((state) => state.syncRevenueCatEntitlement);
  const activateBetaPass = useHungryPlusStore((state) => state.activateBetaPass);
  const [hasHungryPlus, setHasHungryPlus] = useState(storedIsMember);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setHasHungryPlus(storedIsMember);
  }, [storedIsMember]);

  const packagesRef = useRef<Map<string, PurchasesPackage>>(new Map());
  const busyRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    async function load(): Promise<void> {
      const configured = ensureRevenueCatConfigured();
      if (!configured) {
        if (mounted) setIsLoadingOfferings(false);
        return;
      }
      try {
        const [offerings, customerInfo] = await Promise.all([
          Purchases.getOfferings(),
          Purchases.getCustomerInfo(),
        ]);

        if (!mounted) return;

        const active = hasActiveEntitlement(customerInfo);
        setHasHungryPlus(active || useHungryPlusStore.getState().isBetaPass);
        syncRevenueCatEntitlement(active);

        const available = offerings.current?.availablePackages ?? [];
        if (available.length > 0) {
          packagesRef.current = new Map(available.map((pkg) => [pkg.identifier, pkg]));
          setPlans(mapRevenueCatPackages(available));
        }
      } catch (err) {
        if (!mounted) return;
        reportError(err, { area: "hungry_plus_offerings" });
        setErrorMessage(HUNGRY_PLUS_FRIENDLY_ERRORS.plans);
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
  }, [syncRevenueCatEntitlement]);

  const purchasePlan = useCallback(
    async (planId: PlanId): Promise<PurchaseOutcome> => {
      const selectedPlan = plans.find((p) => p.id === planId);
      if (!selectedPlan) {
        return { success: false, errorMessage: HUNGRY_PLUS_FRIENDLY_ERRORS.unavailable };
      }

      // During the beta nothing is sold: the pass is switched on here, and the store is never
      // asked, even when a store package exists.
      if (isBetaMode) {
        activateBetaPass(planId);
        setHasHungryPlus(true);
        return { success: true };
      }

      const rcPackage = packagesRef.current.get(selectedPlan.rcPackageId);
      if (!rcPackage) {
        return { success: false, errorMessage: HUNGRY_PLUS_FRIENDLY_ERRORS.unavailable };
      }

      // A second tap while the store sheet is opening must not start a second purchase.
      if (busyRef.current) return { success: false, cancelled: true };
      busyRef.current = true;
      setIsPurchasing(true);
      setErrorMessage(null);
      try {
        const { customerInfo } = await Purchases.purchasePackage(rcPackage);
        const active = hasActiveEntitlement(customerInfo);
        setHasHungryPlus(active);
        syncRevenueCatEntitlement(active, planId);
        return { success: active };
      } catch (err) {
        if (isPurchasesError(err) && err.userCancelled) {
          return { success: false, cancelled: true };
        }
        reportError(err, { area: "hungry_plus_purchase" });
        setErrorMessage(HUNGRY_PLUS_FRIENDLY_ERRORS.purchase);
        return { success: false, errorMessage: HUNGRY_PLUS_FRIENDLY_ERRORS.purchase };
      } finally {
        busyRef.current = false;
        setIsPurchasing(false);
      }
    },
    [activateBetaPass, isBetaMode, plans, syncRevenueCatEntitlement],
  );

  const restorePurchases = useCallback(async (): Promise<boolean> => {
    // Restore and purchase never run together.
    if (busyRef.current) return false;
    busyRef.current = true;
    setIsRestoring(true);
    setErrorMessage(null);
    try {
      const configured = ensureRevenueCatConfigured();
      if (!configured) {
        const fallbackActive = useHungryPlusStore.getState().isMember;
        setHasHungryPlus(fallbackActive);
        return fallbackActive;
      }
      const customerInfo = await Purchases.restorePurchases();
      const active = hasActiveEntitlement(customerInfo);
      setHasHungryPlus(active);
      syncRevenueCatEntitlement(active);
      return active;
    } catch (err) {
      reportError(err, { area: "hungry_plus_restore" });
      setErrorMessage(HUNGRY_PLUS_FRIENDLY_ERRORS.restore);
      return false;
    } finally {
      busyRef.current = false;
      setIsRestoring(false);
    }
  }, [syncRevenueCatEntitlement]);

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
