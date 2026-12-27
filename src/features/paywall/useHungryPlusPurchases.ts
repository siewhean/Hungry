import { useCallback, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import Purchases, { CustomerInfo, PurchasesError, PurchasesPackage } from "react-native-purchases";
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
  /** Plans the store sells in this build: buying one charges, in a beta build too. */
  storePlanIds: ReadonlySet<PlanId>;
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

let revenueCatConfigured = false;

function ensureRevenueCatConfigured(): boolean {
  if (revenueCatConfigured) return true;
  const apiKey =
    Platform.OS === "ios"
      ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
      : process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;
  if (!apiKey || typeof Purchases.configure !== "function") {
    return false;
  }
  try {
    Purchases.configure({ apiKey });
    revenueCatConfigured = true;
    return true;
  } catch {
    return false;
  }
}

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
  const [storePlanIds, setStorePlanIds] = useState<ReadonlySet<PlanId>>(new Set());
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
          const storePlans = mapRevenueCatPackages(available);
          setPlans(storePlans);
          setStorePlanIds(
            new Set(
              storePlans
                .filter((plan) => packagesRef.current.has(plan.rcPackageId))
                .map((plan) => plan.id),
            ),
          );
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
  }, [syncRevenueCatEntitlement]);

  const purchasePlan = useCallback(
    async (planId: PlanId): Promise<PurchaseOutcome> => {
      const selectedPlan = plans.find((p) => p.id === planId);
      if (!selectedPlan) {
        return { success: false, errorMessage: "Selected plan is unavailable." };
      }

      const rcPackage = packagesRef.current.get(selectedPlan.rcPackageId);
      if (!rcPackage) {
        if (isBetaMode) {
          activateBetaPass(planId);
          setHasHungryPlus(true);
          return { success: true };
        }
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
        syncRevenueCatEntitlement(active, planId);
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
    [activateBetaPass, isBetaMode, plans, syncRevenueCatEntitlement],
  );

  const restorePurchases = useCallback(async (): Promise<boolean> => {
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
      const message = err instanceof Error ? err.message : "Could not restore purchases.";
      setErrorMessage(message);
      return false;
    } finally {
      setIsRestoring(false);
    }
  }, [syncRevenueCatEntitlement]);

  return {
    plans,
    storePlanIds,
    isLoadingOfferings,
    isPurchasing,
    isRestoring,
    hasHungryPlus,
    errorMessage,
    purchasePlan,
    restorePurchases,
  };
}
